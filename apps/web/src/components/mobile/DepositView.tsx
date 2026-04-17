'use client';

import { useEffect, useMemo, useState } from 'react';
import { CreditCard, LoaderCircle, ShieldCheck } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { api } from '@/lib/api';
import { getCountryByCurrency } from '@/lib/countries';

export function DepositView() {
  const user = useAuthStore((state) => state.user);

  const [amount, setAmount] = useState('1000');
  const [statusMessage, setStatusMessage] = useState('');
  const [isLaunchingCheckout, setIsLaunchingCheckout] = useState(false);
  const [sourceCurrency, setSourceCurrency] = useState('NGN');

  const walletCurrencies = useMemo(() => {
    const currencies = Array.from(new Set((user?.wallets || []).map((wallet) => wallet.currency)));
    return currencies.length > 0 ? currencies : ['NGN'];
  }, [user?.wallets]);

  useEffect(() => {
    if (!walletCurrencies.includes(sourceCurrency)) {
      setSourceCurrency(walletCurrencies[0]);
    }
  }, [walletCurrencies, sourceCurrency]);

  const parsedAmount = useMemo(() => {
    const numericAmount = Number.parseFloat(amount.replace(/,/g, ''));
    return Number.isFinite(numericAmount) ? numericAmount : 0;
  }, [amount]);

  const walletBalance = useMemo(() => {
    const wallet = user?.wallets?.find((entry) => entry.currency === sourceCurrency);
    return wallet ? Number(wallet.balance) : 0;
  }, [user?.wallets, sourceCurrency]);

  const country = getCountryByCurrency(sourceCurrency);

  function formatAmount(value: number): string {
    return value.toLocaleString('en-NG', {
      minimumFractionDigits: sourceCurrency === 'UGX' ? 0 : 2,
      maximumFractionDigits: sourceCurrency === 'UGX' ? 0 : 2,
    });
  }

  async function handleFundWallet() {
    if (parsedAmount < 100) {
      setStatusMessage(`Enter at least ${sourceCurrency} 100 to continue.`);
      return;
    }

    setStatusMessage('Preparing secure Interswitch checkout...');
    setIsLaunchingCheckout(true);

    try {
      const response = await api.payments.initiate({
        amount: parsedAmount,
        email: user?.email || '',
        customerId: user?.id || '',
        description: `Wallet funding (${sourceCurrency})`,
      });

      const paymentUrl = response.data?.data?.paymentUrl as string | undefined;
      if (!paymentUrl) {
        throw new Error('Unable to initialize checkout.');
      }

      window.location.href = paymentUrl;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Deposit initialization failed.';
      setStatusMessage(message);
      setIsLaunchingCheckout(false);
    }
  }

  return (
    <div className="h-full p-5 pb-28">
      <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
        <p className="text-xs uppercase tracking-[0.2em] text-text-muted">Wallet Deposit</p>
        <h1 className="mt-2 font-display text-3xl text-text-primary">Fund With Interswitch</h1>
        <p className="mt-3 text-sm leading-relaxed text-text-secondary">
          Choose the wallet currency to credit and continue to Interswitch secure checkout.
        </p>

        <label htmlFor="mobileDepositCurrency" className="mt-7 block text-sm font-medium text-text-secondary">
          Wallet Currency
        </label>
        <select
          id="mobileDepositCurrency"
          value={sourceCurrency}
          onChange={(event) => setSourceCurrency(event.target.value)}
          className="mt-2 w-full rounded-2xl border border-border bg-page px-4 py-3 text-text-primary outline-none focus:border-brand-amber"
        >
          {walletCurrencies.map((currency) => {
            const currencyCountry = getCountryByCurrency(currency);
            return (
              <option key={currency} value={currency}>
                {currencyCountry.flag} {currency} - {currencyCountry.name}
              </option>
            );
          })}
        </select>

        <label htmlFor="depositAmount" className="mt-7 block text-sm font-medium text-text-secondary">
          Amount ({sourceCurrency})
        </label>
        <div className="mt-2 rounded-2xl border border-border bg-page px-4 py-4">
          <input
            id="depositAmount"
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="w-full bg-transparent font-mono text-3xl text-text-primary outline-none placeholder:text-text-muted"
          />
          <p className="mt-2 text-xs text-text-muted">
            {sourceCurrency} {formatAmount(parsedAmount > 0 ? parsedAmount : 0)}
          </p>
        </div>

        <div className="mt-4 rounded-2xl bg-subtle p-3 text-sm text-text-secondary">
          <p className="font-medium text-text-primary">Wallet Balance</p>
          <p className="font-mono">
            {country.currencySymbol} {formatAmount(walletBalance)}
          </p>
        </div>

        <button
          type="button"
          onClick={handleFundWallet}
          disabled={!amount.trim() || parsedAmount <= 0 || isLaunchingCheckout}
          className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-navy py-4 text-base font-semibold text-white transition hover:bg-navy-medium disabled:cursor-not-allowed disabled:bg-navy/40"
        >
          {isLaunchingCheckout ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5" />}
          {isLaunchingCheckout ? 'Redirecting to checkout...' : 'Pay with Interswitch'}
        </button>

        <div className="mt-4 rounded-2xl border border-border bg-page p-3 text-xs text-text-secondary">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 text-success" />
            <p>
              Checkout is launched by backend Interswitch APIs and opens on a secure hosted payment page.
            </p>
          </div>
        </div>

        {statusMessage && (
          <p className="mt-4 text-sm font-medium text-text-primary">{statusMessage}</p>
        )}
      </div>
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CreditCard, LoaderCircle, ShieldCheck, XCircle } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { api } from '@/lib/api';
import { getCountryByCurrency } from '@/lib/countries';
import {
  initInterswitchFunding,
  launchInlineCheckout,
  loadInterswitchInlineScript,
  verifyInterswitchFunding,
} from '@/services/interswitchPaymentService';

type PaymentUiState = 'idle' | 'initializing' | 'checkout' | 'verifying' | 'success' | 'failed' | 'unverified' | 'cancelled';

function inferCheckoutCancelled(checkoutResponse: unknown): boolean {
  if (!checkoutResponse || typeof checkoutResponse !== 'object') return false;
  const raw = checkoutResponse as Record<string, unknown>;

  const maybeCode =
    raw.responseCode ??
    raw.response_code ??
    raw.respCode ??
    raw.respcode ??
    raw.status ??
    raw.message;

  const text = String(maybeCode || '').toLowerCase();
  return text.includes('cancel') || text.includes('close');
}

export function DepositView() {
  const user = useAuthStore((state) => state.user);
  const updateUser = useAuthStore((state) => state.updateUser);

  const [amount, setAmount] = useState('1000');
  const [statusMessage, setStatusMessage] = useState('');
  const [sourceCurrency, setSourceCurrency] = useState('NGN');
  const [uiState, setUiState] = useState<PaymentUiState>('idle');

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

  const isBusy = uiState === 'initializing' || uiState === 'checkout' || uiState === 'verifying';

  async function refreshWallets() {
    try {
      const me = await api.users.getMe();
      if (me.data) {
        updateUser(me.data);
      }
    } catch {
      // no-op
    }
  }

  async function handleFundWallet() {
    if (parsedAmount < 100) {
      setStatusMessage(`Enter at least ${sourceCurrency} 100 to continue.`);
      return;
    }

    if (!user?.email || !user?.id) {
      setStatusMessage('You must be logged in with a valid email to continue.');
      return;
    }

    const customerName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email;

    setStatusMessage('Preparing secure Interswitch checkout...');
    setUiState('initializing');

    try {
      const initResult = await initInterswitchFunding({
        amount: parsedAmount,
        email: user.email,
        fullName: customerName,
        userId: user.id,
      });

      await loadInterswitchInlineScript(initResult.mode);

      setUiState('checkout');
      setStatusMessage('Checkout opened. Complete payment to continue verification.');

      launchInlineCheckout({
        merchant_code: initResult.merchantCode,
        pay_item_id: initResult.payItemId,
        pay_item_name: initResult.payItemName,
        txn_ref: initResult.txnRef,
        amount: initResult.amountMinor,
        currency: initResult.currency,
        cust_email: user.email,
        cust_name: customerName,
        site_redirect_url: initResult.redirectUrl,
        mode: initResult.mode,
        onComplete: async (checkoutResponse: unknown) => {
          setUiState('verifying');
          setStatusMessage('Verifying payment...');

          try {
            const verifyResult = await verifyInterswitchFunding({
              txnRef: initResult.txnRef,
              expectedAmountMinor: initResult.amountMinor,
              checkoutResponse,
            });

            if (verifyResult.status === 'success') {
              setUiState('success');
              setStatusMessage('Payment approved and wallet credited successfully.');
              await refreshWallets();
              return;
            }

            if (verifyResult.status === 'unverified') {
              setUiState('unverified');
              setStatusMessage('Payment is pending confirmation. Please retry shortly.');
              return;
            }

            if (inferCheckoutCancelled(checkoutResponse)) {
              setUiState('cancelled');
              setStatusMessage('Payment cancelled. Wallet not credited.');
              return;
            }

            setUiState('failed');
            setStatusMessage(verifyResult.message || 'Payment verification failed.');
          } catch (error: unknown) {
            setUiState('unverified');
            setStatusMessage(error instanceof Error ? error.message : 'Unable to verify payment right now.');
          }
        },
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Deposit initialization failed.';
      setStatusMessage(message);
      setUiState('failed');
    }
  }

  return (
    <div className="h-full p-5 pb-28">
      <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
        <p className="text-xs uppercase tracking-[0.2em] text-text-muted">Wallet Deposit</p>
        <h1 className="mt-2 font-display text-3xl text-text-primary">Fund With Interswitch</h1>
        <p className="mt-3 text-sm leading-relaxed text-text-secondary">
          Choose wallet currency, open secure inline checkout, and wait for backend verification before credit.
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
          disabled={!amount.trim() || parsedAmount <= 0 || isBusy}
          className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-navy py-4 text-base font-semibold text-white transition hover:bg-navy-medium disabled:cursor-not-allowed disabled:bg-navy/40"
        >
          {isBusy ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5" />}
          {uiState === 'verifying' ? 'Verifying payment...' : isBusy ? 'Processing...' : 'Pay with Interswitch'}
        </button>

        <div className="mt-4 rounded-2xl border border-border bg-page p-3 text-xs text-text-secondary">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 text-success" />
            <p>
              Wallet credits are applied only after secure backend verification with Interswitch.
            </p>
          </div>
        </div>

        {statusMessage && (
          <p className="mt-4 flex items-center gap-2 text-sm font-medium text-text-primary">
            {uiState === 'success' ? <CheckCircle2 className="h-4 w-4 text-success" /> : null}
            {uiState === 'failed' || uiState === 'cancelled' ? <XCircle className="h-4 w-4 text-error" /> : null}
            {statusMessage}
          </p>
        )}
      </div>
    </div>
  );
}

'use client';

import { useMemo, useState } from 'react';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PILOT_COUNTRIES } from '@/lib/countries';
import {
  initInterswitchFunding,
  launchInlineCheckout,
  loadInterswitchInlineScript,
  verifyInterswitchFunding,
} from '@/services/interswitchPaymentService';

type PaymentState = 'idle' | 'initializing' | 'checkout' | 'verifying' | 'success' | 'failed' | 'unverified';

export default function FundWalletPage() {
  const { user } = useAuthStore();
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('NGN');
  const [state, setState] = useState<PaymentState>('idle');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const selectedCountry = useMemo(
    () => PILOT_COUNTRIES.find((country) => country.currency === currency) ?? PILOT_COUNTRIES[0],
    [currency]
  );

  async function handleFund() {
    if (!user?.id || !user?.email) {
      setError('You must be signed in to fund your wallet.');
      return;
    }

    if (!amount || Number(amount) <= 0) {
      setError('Please enter a valid amount.');
      return;
    }

    setError('');
    setMessage('Preparing secure checkout...');
    setState('initializing');

    try {
      const customerName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email;

      const initResult = await initInterswitchFunding({
        amount: Number(amount),
        email: user.email,
        fullName: customerName,
        userId: user.id,
      });

      await loadInterswitchInlineScript(initResult.mode);

      setState('checkout');
      setMessage('Checkout opened. Complete payment to continue verification.');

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
          setState('verifying');
          setMessage('Verifying payment...');

          try {
            const verifyResult = await verifyInterswitchFunding({
              txnRef: initResult.txnRef,
              expectedAmountMinor: initResult.amountMinor,
              checkoutResponse,
            });

            if (verifyResult.status === 'success') {
              setState('success');
              setMessage('Wallet funded successfully.');
              return;
            }

            if (verifyResult.status === 'unverified') {
              setState('unverified');
              setMessage('Payment pending confirmation. Please retry shortly.');
              return;
            }

            setState('failed');
            setMessage(verifyResult.message || 'Payment verification failed.');
          } catch (verifyError) {
            setState('unverified');
            setMessage(verifyError instanceof Error ? verifyError.message : 'Unable to verify payment.');
          }
        },
      });
    } catch (err) {
      const errorValue = err as Error;
      setError(errorValue.message || 'Funding failed. Please try again.');
      setState('failed');
      setMessage('');
    }
  }

  return (
    <div className="max-w-md mx-auto mt-10 px-4">
      <Card>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Fund Wallet</h1>
        <p className="text-gray-500 text-sm mb-6">Add money to your Axios Pay wallet instantly.</p>

        <div className="mb-4">
          <label className="text-sm font-medium text-gray-700 block mb-1">Currency</label>
          <select
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {PILOT_COUNTRIES.map((country) => (
              <option key={country.currency} value={country.currency}>
                {country.flag} {country.currency} - {country.name}
              </option>
            ))}
          </select>
        </div>

        <Input
          label={`Amount (${selectedCountry.currencySymbol})`}
          type="number"
          min="0"
          step="0.01"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder={`e.g. ${currency === 'NGN' ? '5000' : '500'}`}
          error={error}
        />

        {amount && Number(amount) > 0 ? (
          <div className="mt-4 p-3 bg-blue-50 rounded-lg text-sm text-blue-800">
            You are funding <strong>{selectedCountry.currencySymbol}{Number(amount).toLocaleString()}</strong> to your {currency} wallet.
          </div>
        ) : null}

        <Button className="w-full mt-6" onClick={handleFund} loading={state === 'initializing' || state === 'checkout' || state === 'verifying'} disabled={!amount || Number(amount) <= 0 || state === 'initializing' || state === 'checkout' || state === 'verifying'}>
          {state === 'verifying' ? 'Verifying payment...' : 'Fund Wallet'}
        </Button>

        {message ? <p className="text-sm text-gray-700 mt-4">{message}</p> : null}
      </Card>
    </div>
  );
}

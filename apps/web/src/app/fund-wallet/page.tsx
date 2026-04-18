'use client';

import { useState } from 'react';
import { useAuthStore } from '@/store/authStore';
import {
  initInterswitchFunding,
  launchHostedInterswitchCheckout,
  verifyInterswitchFunding,
} from '@/services/interswitchPaymentService';
import { inferCheckoutCancelled } from '@/services/interswitchCheckoutUtils';

type FundingState = 'idle' | 'initializing' | 'checkout' | 'verifying' | 'success' | 'failed' | 'pending';

export default function FundWalletPage() {
  const user = useAuthStore((state) => state.user);
  const [amount, setAmount] = useState<string>('1000');
  const [email, setEmail] = useState<string>(user?.email || '');
  const [state, setState] = useState<FundingState>('idle');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function handleFundWallet() {
    setError('');
    setMessage('');

    try {
      const amountValue = Number(amount);
      if (!Number.isFinite(amountValue) || amountValue <= 0) {
        setError('Please enter a valid positive numeric amount.');
        return;
      }
      if (amountValue < 100) {
        setError('Please enter an amount of at least ₦100.');
        return;
      }

      if (!user?.id || !email.trim()) {
        setError('Please sign in and provide a valid email.');
        return;
      }

      const customerName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || email.trim();

      setState('initializing');
      setMessage('Preparing secure checkout...');

      const initResult = await initInterswitchFunding({
        amount: amountValue,
        email: email.trim(),
        fullName: customerName,
        currency: '566',
        userId: user.id,
      });

      setState('checkout');
      const launchResult = await launchHostedInterswitchCheckout({
        checkout: initResult,
        customerEmail: email.trim(),
        customerName,
        onFallback: (reason) => setMessage(reason),
        onComplete: async (checkoutResponse: unknown) => {
          console.info('[Interswitch][Frontend] verify trigger from checkout callback', {
            txnRef: initResult.txnRef,
          });
          if (inferCheckoutCancelled(checkoutResponse)) {
            setState('failed');
            setMessage('Payment was cancelled. Wallet not credited.');
            return;
          }
          setState('verifying');
          setMessage('Verifying payment...');

          try {
            const verifyResult = await verifyInterswitchFunding({
              txnRef: initResult.txnRef,
              expectedAmountMinor: initResult.amountMinor,
              checkoutResponse,
            });

            if (verifyResult.success === true && verifyResult.status === 'success') {
              setState('success');
              setMessage('Payment approved and wallet credited successfully.');
              return;
            }

            if (verifyResult.status === 'unverified' || verifyResult.status === 'pending') {
              setState('pending');
              setMessage('Payment is pending confirmation. Please retry shortly.');
              return;
            }

            if (verifyResult.status === 'cancelled') {
              setState('failed');
              setMessage('Payment was cancelled. Wallet not credited.');
              return;
            }

            setState('failed');
            setMessage(verifyResult.message || 'Payment failed.');
          } catch (verifyError) {
            setState('pending');
            setMessage(verifyError instanceof Error ? verifyError.message : 'Verification could not be completed.');
          }
        },
      });

      if (launchResult.launchedMode === 'inline') {
        setMessage('Checkout opened. Complete payment to continue verification.');
      }
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e?.response?.data?.message || e?.message || 'Failed to initialize funding.');
      setState('failed');
    }
  }

  return (
    <main className="max-w-md mx-auto p-6 space-y-4">
      <h1 className="text-2xl font-semibold">Fund Wallet</h1>
      <p className="text-sm text-text-secondary">
        Enter amount and email, launch inline checkout, then wait for backend verification before wallet credit.
      </p>

      <div className="space-y-1">
        <label className="text-sm font-medium">Email</label>
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="w-full rounded-btn border border-border px-3 py-2.5"
          placeholder="you@example.com"
        />
      </div>

      <div className="space-y-1">
        <label className="text-sm font-medium">Amount (NGN)</label>
        <input
          type="number"
          min={100}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          className="w-full rounded-btn border border-border px-3 py-2.5"
          placeholder="1000"
        />
      </div>

      {error && <p className="text-sm text-error">{error}</p>}
      {message && <p className="text-sm text-text-secondary">{message}</p>}

      <button
        type="button"
        onClick={handleFundWallet}
        disabled={state === 'initializing' || state === 'checkout' || state === 'verifying'}
        className="w-full rounded-btn bg-brand-amber text-white py-2.5 disabled:opacity-60"
      >
        {state === 'verifying'
          ? 'Verifying Payment...'
          : state === 'initializing' || state === 'checkout'
            ? 'Processing...'
            : 'Fund Wallet'}
      </button>
    </main>
  );
}

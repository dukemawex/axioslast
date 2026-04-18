'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { verifyInterswitchFunding } from '@/services/interswitchPaymentService';

type VerifyState = 'verifying' | 'success' | 'failed' | 'pending';

function PaymentSuccessContent() {
  const searchParams = useSearchParams();
  const [state, setState] = useState<VerifyState>('verifying');
  const [message, setMessage] = useState('Verifying payment securely...');

  const txnRef = useMemo(
    () => searchParams.get('txnref') || searchParams.get('ref') || '',
    [searchParams]
  );
  const redirectTxnRef = useMemo(() => searchParams.get('txnref') || '', [searchParams]);
  const redirectRef = useMemo(() => searchParams.get('ref') || '', [searchParams]);

  useEffect(() => {
    let active = true;

    async function verify() {
      if (!txnRef) {
        setState('failed');
        setMessage('Missing transaction reference. Please verify from your dashboard.');
        return;
      }

      try {
        console.info('[Interswitch][Frontend] redirect return params received', {
          txnref: redirectTxnRef,
          ref: redirectRef,
        });
        console.info('[Interswitch][Frontend] verify trigger from redirect return', {
          txnRef,
        });
        const result = await verifyInterswitchFunding({ txnRef });
        if (!active) return;

        if (result.success === true && result.status === 'success') {
          setState('success');
          setMessage('Payment verified and wallet credited successfully.');
          return;
        }

        if (result.status === 'unverified' || result.status === 'pending') {
          setState('pending');
          setMessage('Payment is pending confirmation. Please retry shortly.');
          return;
        }

        if (result.status === 'cancelled') {
          setState('failed');
          setMessage('Payment was cancelled. Wallet was not credited.');
          return;
        }

        setState('failed');
        setMessage(result.message || 'Payment verification failed.');
      } catch (err: unknown) {
        if (!active) return;
        const e = err as { response?: { data?: { message?: string } }; message?: string };
        setState('failed');
        setMessage(e?.response?.data?.message || e?.message || 'Unable to verify payment.');
      }
    }

    void verify();

    return () => {
      active = false;
    };
  }, [redirectRef, redirectTxnRef, txnRef]);

  return (
    <main className="max-w-md mx-auto p-6 space-y-4">
      <h1 className="text-2xl font-semibold text-success">
        {state === 'success' ? 'Payment Verified' : state === 'verifying' ? 'Verifying Payment' : 'Payment Status'}
      </h1>
      <p className="text-sm text-text-secondary">Wallet funding is only confirmed after backend requery verification.</p>
      <p className="text-xs text-text-muted break-all">Reference: {txnRef || 'N/A'}</p>
      <p className="text-sm text-text-primary">{message}</p>
    </main>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense fallback={<div className="max-w-md mx-auto p-6 text-sm text-text-secondary">Loading...</div>}>
      <PaymentSuccessContent />
    </Suspense>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { verifyInterswitchFunding } from '@/services/interswitchPaymentService';
import { isVerifiedFundingSuccess } from '@/services/interswitchCheckoutUtils';

type VerifyStatus = 'verifying' | 'success' | 'failed' | 'pending';

interface VerifyDetails {
  amountMajor?: number;
  currency?: string;
}

export default function FundCallbackPage() {
  const params = useSearchParams();
  const router = useRouter();
  const txnRefParam = params.get('txnref');
  const refParam = params.get('ref');
  const reference = txnRefParam || refParam;
  const [status, setStatus] = useState<VerifyStatus>('verifying');
  const [details, setDetails] = useState<VerifyDetails | null>(null);

  useEffect(() => {
    if (!reference) {
      setStatus('failed');
      return;
    }

    console.info('[Interswitch][Frontend] redirect return params received', {
      txnref: txnRefParam,
      ref: refParam,
    });
    console.info('[Interswitch][Frontend] verify trigger from redirect return', {
      txnRef: reference,
    });
    verifyInterswitchFunding({ txnRef: reference })
      .then((data) => {
        setDetails({ amountMajor: data.amountMajor, currency: data.currency });
        if (isVerifiedFundingSuccess(data)) {
          setStatus('success');
          return;
        }

        if (data.status === 'unverified' || data.status === 'pending') {
          setStatus('pending');
          return;
        }

        if (data.status === 'cancelled') {
          setStatus('failed');
          return;
        }

        setStatus('failed');
      })
      .catch(() => {
        setStatus('failed');
      });
  }, [reference, refParam, txnRefParam]);

  return (
    <div className="max-w-md mx-auto mt-16 px-4">
      <Card>
        {status === 'verifying' ? (
          <div className="text-center py-8">
            <div className="animate-spin w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full mx-auto mb-4" />
            <p className="text-gray-600">Verifying your payment...</p>
          </div>
        ) : null}

        {status === 'success' ? (
          <div className="text-center py-6">
            <div className="text-5xl mb-4">✅</div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">Wallet Funded!</h2>
            <p className="text-gray-600 mb-6">
              <strong>{details?.currency} {details?.amountMajor?.toLocaleString()}</strong> has been added to your wallet.
            </p>
            <Button onClick={() => router.push('/dashboard')}>Go to Dashboard</Button>
          </div>
        ) : null}

        {status === 'pending' ? (
          <div className="text-center py-6">
            <div className="text-5xl mb-4">⏳</div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">Payment Pending Verification</h2>
            <p className="text-gray-500 mb-6">Your payment is still being confirmed. Please retry shortly.</p>
            <Button variant="secondary" onClick={() => router.refresh()}>Retry Verification</Button>
          </div>
        ) : null}

        {status === 'failed' ? (
          <div className="text-center py-6">
            <div className="text-5xl mb-4">❌</div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">Payment Failed</h2>
            <p className="text-gray-500 mb-6">Your wallet was not funded.</p>
            <Button variant="secondary" onClick={() => router.push('/wallet/fund')}>Try Again</Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

import { api } from '@/lib/api';

export interface InterswitchInitResponse {
  merchantCode: string;
  payItemId: string;
  payItemName: string;
  txnRef: string;
  amountMinor: number;
  currency: string;
  mode: 'TEST' | 'LIVE';
  redirectUrl: string;
}

export interface InterswitchVerifyResponse {
  success: boolean;
  status: 'success' | 'failed' | 'unverified' | 'pending';
  message: string;
  txnRef: string;
  amountMinor: number;
  amountMajor: number;
  currency: string;
  wasAlreadyProcessed: boolean;
  providerResponseCode?: string;
  providerResponseDescription?: string;
  paymentReference?: string;
  retrievalReferenceNumber?: string;
}

export interface WebpayCheckoutRequest {
  merchant_code: string;
  pay_item_id: string;
  pay_item_name: string;
  txn_ref: string;
  amount: number;
  currency: string;
  cust_email: string;
  cust_name: string;
  site_redirect_url: string;
  mode: 'TEST' | 'LIVE';
  onComplete: (response: unknown) => void;
}

declare global {
  interface Window {
    webpayCheckout?: (request: WebpayCheckoutRequest) => void;
  }
}

const SCRIPT_URLS = {
  TEST: 'https://newwebpay.qa.interswitchng.com/inline-checkout.js',
  LIVE: 'https://newwebpay.interswitchng.com/inline-checkout.js',
} as const;

function resolveScriptUrl(mode: 'TEST' | 'LIVE'): string {
  return SCRIPT_URLS[mode];
}

export async function initInterswitchFunding(payload: {
  amount: number;
  email: string;
  fullName?: string;
  name?: string;
  userId?: string;
}): Promise<InterswitchInitResponse> {
  const response = await api.payments.initiateInterswitch(payload);
  return response.data.data as InterswitchInitResponse;
}

export async function verifyInterswitchFunding(payload: {
  txnRef: string;
  expectedAmountMinor?: number;
  checkoutResponse?: unknown;
}): Promise<InterswitchVerifyResponse> {
  const response = await api.payments.verifyInterswitch(payload);
  return response.data.data as InterswitchVerifyResponse;
}

export async function loadInterswitchInlineScript(mode: 'TEST' | 'LIVE'): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('Inline checkout is only available in the browser.');
  }

  if (window.webpayCheckout) {
    return;
  }

  const scriptUrl = resolveScriptUrl(mode);

  const existingScript = Array.from(document.getElementsByTagName('script')).find(
    (script) => script.src === scriptUrl
  ) as HTMLScriptElement | undefined;
  if (existingScript) {
    await new Promise<void>((resolve, reject) => {
      if (window.webpayCheckout) {
        resolve();
        return;
      }

      existingScript.addEventListener('load', () => resolve(), { once: true });
      existingScript.addEventListener('error', () => reject(new Error('Failed to load Interswitch script.')), { once: true });
    });

    return;
  }

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Interswitch script.'));
    document.body.appendChild(script);
  });

  if (!window.webpayCheckout) {
    throw new Error('Interswitch checkout SDK did not initialize correctly.');
  }
}

export function launchInlineCheckout(request: WebpayCheckoutRequest): void {
  if (typeof window === 'undefined' || typeof window.webpayCheckout !== 'function') {
    throw new Error('Interswitch checkout script is not available.');
  }

  window.webpayCheckout(request);
}

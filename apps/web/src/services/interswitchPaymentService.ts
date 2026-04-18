import { api } from '@/lib/api';

export interface InterswitchInitResponse {
  merchantCode: string;
  payItemId: string;
  payItemName: string;
  txnRef: string;
  amountMinor: number;
  currency: string;
  customerEmail: string;
  customerName: string;
  mode: 'TEST' | 'LIVE';
  redirectUrl: string;
  redirectCheckoutUrl: string;
}

export interface InterswitchVerifyResponse {
  success: boolean;
  status: 'success' | 'failed' | 'unverified' | 'pending' | 'cancelled';
  message: string;
  txnRef: string;
  amountMinor: number;
  amountMajor: number;
  currency: string;
  wasAlreadyProcessed: boolean;
  providerResponseCode: string | null;
  providerResponseMessage: string | null;
  paymentReference: string | null;
  retrievalReferenceNumber: string | null;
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

export interface HostedCheckoutLaunchOptions {
  checkout: InterswitchInitResponse;
  customerEmail: string;
  customerName: string;
  onComplete: (response: unknown) => void;
  onFallback?: (reason: string) => void;
}

export interface HostedCheckoutLaunchResult {
  launchedMode: 'inline' | 'redirect';
  reason?: string;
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

const DEFAULT_SCRIPT_TIMEOUT_MS = 15000;

function resolveScriptUrl(mode: 'TEST' | 'LIVE'): string {
  return SCRIPT_URLS[mode];
}

function createTimeout(ms: number, message: string): Promise<never> {
  return new Promise((_, reject) => {
    window.setTimeout(() => reject(new Error(message)), ms);
  });
}

function isInterswitchVerifyResponse(payload: unknown): payload is InterswitchVerifyResponse {
  if (!payload || typeof payload !== 'object') return false;
  const record = payload as Record<string, unknown>;
  return (
    typeof record.success === 'boolean' &&
    typeof record.status === 'string' &&
    typeof record.txnRef === 'string'
  );
}

function canOpenPopupWindow(): boolean {
  console.info('[Interswitch][Frontend] popup attempt started');
  const popup = window.open('', '_blank', 'width=1,height=1,left=0,top=0');
  if (!popup) {
    console.warn('[Interswitch][Frontend] popup blocked');
    return false;
  }
  popup.close();
  console.info('[Interswitch][Frontend] popup probe opened successfully');
  return true;
}

function redirectToHostedCheckout(checkoutUrl: string): void {
  console.info('[Interswitch][Frontend] redirect fallback used', { checkoutUrl });
  window.location.assign(checkoutUrl);
}

export async function initInterswitchFunding(payload: {
  amount: number;
  email: string;
  fullName?: string;
  name?: string;
  currency?: string;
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
  const body = response.data;
  if (!isInterswitchVerifyResponse(body)) {
    throw new Error('Unexpected Interswitch verify response format.');
  }
  return body;
}

export async function loadInterswitchInlineScript(mode: 'TEST' | 'LIVE', timeoutMs = DEFAULT_SCRIPT_TIMEOUT_MS): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('Inline checkout is only available in the browser.');
  }

  if (window.webpayCheckout) {
    console.info('[Interswitch][Frontend] checkout script already available');
    return;
  }

  const scriptUrl = resolveScriptUrl(mode);
  console.info('[Interswitch][Frontend] checkout script requested', { mode, scriptUrl });

  const existingScript = Array.from(document.getElementsByTagName('script')).find(
    (script) => script.src === scriptUrl
  ) as HTMLScriptElement | undefined;

  if (existingScript) {
    await Promise.race([
      new Promise<void>((resolve, reject) => {
        if (window.webpayCheckout) {
          resolve();
          return;
        }

        existingScript.addEventListener('load', () => resolve(), { once: true });
        existingScript.addEventListener(
          'error',
          () => reject(new Error('Failed to load Interswitch checkout script.')),
          {
            once: true,
          }
        );
      }),
      createTimeout(timeoutMs, 'Timed out loading Interswitch checkout script.'),
    ]);

    if (!window.webpayCheckout) {
      console.error('[Interswitch][Frontend] checkout script loaded but SDK unavailable');
      throw new Error('Interswitch checkout script loaded but SDK is unavailable.');
    }
    console.info('[Interswitch][Frontend] checkout script loaded from existing script tag');
    return;
  }

  await Promise.race([
    new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = scriptUrl;
      script.async = true;
      script.onload = () => {
        console.info('[Interswitch][Frontend] checkout script loaded', { scriptUrl });
        resolve();
      };
      script.onerror = () => {
        console.error('[Interswitch][Frontend] checkout script failed', { scriptUrl });
        reject(new Error('Failed to load Interswitch checkout script.'));
      };
      document.body.appendChild(script);
    }),
    createTimeout(timeoutMs, 'Timed out loading Interswitch checkout script.'),
  ]);

  if (!window.webpayCheckout) {
    console.error('[Interswitch][Frontend] checkout SDK missing after script load');
    throw new Error('Interswitch checkout SDK did not initialize correctly.');
  }
}

export function launchInlineCheckout(request: WebpayCheckoutRequest): void {
  if (typeof window === 'undefined' || typeof window.webpayCheckout !== 'function') {
    throw new Error('Interswitch checkout script is not available.');
  }

  console.info('[Interswitch][Frontend] invoking window.webpayCheckout', {
    txnRef: request.txn_ref,
    amount: request.amount,
    mode: request.mode,
  });
  window.webpayCheckout(request);
}

export async function launchHostedInterswitchCheckout(
  options: HostedCheckoutLaunchOptions
): Promise<HostedCheckoutLaunchResult> {
  const { checkout, customerEmail, customerName, onComplete, onFallback } = options;

  if (typeof window === 'undefined') {
    throw new Error('Checkout can only start in a browser context.');
  }

  if (!checkout.redirectCheckoutUrl) {
    throw new Error('Redirect checkout URL is missing from payment initialization.');
  }

  try {
    await loadInterswitchInlineScript(checkout.mode);

    if (!canOpenPopupWindow()) {
      const reason = 'Popup blocked. Redirecting to hosted checkout.';
      onFallback?.(reason);
      console.warn('[Interswitch][Frontend] popup fallback activated', { txnRef: checkout.txnRef, reason });
      redirectToHostedCheckout(checkout.redirectCheckoutUrl);
      return { launchedMode: 'redirect', reason };
    }

    launchInlineCheckout({
      merchant_code: checkout.merchantCode,
      pay_item_id: checkout.payItemId,
      pay_item_name: checkout.payItemName,
      txn_ref: checkout.txnRef,
      amount: checkout.amountMinor,
      currency: checkout.currency,
      cust_email: customerEmail,
      cust_name: customerName,
      site_redirect_url: checkout.redirectUrl,
      mode: checkout.mode,
      onComplete: (response: unknown) => {
        console.info('[Interswitch][Frontend] checkout callback payload received', {
          txnRef: checkout.txnRef,
          payload: response,
        });
        onComplete(response);
      },
    });
    console.info('[Interswitch][Frontend] inline checkout launch complete', { txnRef: checkout.txnRef });

    return { launchedMode: 'inline' };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Inline checkout failed. Redirecting to hosted checkout.';
    onFallback?.(reason);
    console.warn('[Interswitch][Frontend] inline checkout failed, using redirect fallback', {
      txnRef: checkout.txnRef,
      reason,
    });
    redirectToHostedCheckout(checkout.redirectCheckoutUrl);
    return { launchedMode: 'redirect', reason };
  }
}

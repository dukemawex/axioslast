import crypto from 'crypto';
import axios, { AxiosError } from 'axios';
import { nanoid } from 'nanoid';
import { env } from '../config/env';
import { redis } from '../config/redis';
import { prisma } from '../config/prisma';
import { sendRateProvidersOutageEmail } from './email.service';

const TOKEN_CACHE_KEY = 'interswitch:token';

interface OAuthTokenResponse {
  access_token: string;
  expires_in?: number;
}

interface CheckoutResponse {
  paymentLink?: string;
  paymentUrl?: string;
  checkoutUrl?: string;
  data?: {
    paymentLink?: string;
    paymentUrl?: string;
    checkoutUrl?: string;
  };
}

interface QueryTransactionResponse {
  ResponseCode?: string;
  responseCode?: string;
  status?: string;
  paymentStatus?: string;
  amount?: number | string;
  Amount?: number | string;
  cardToken?: string;
  paymentToken?: string;
  token?: string;
}

const TRANSFER_CURRENCY_CODE: Record<string, string> = {
  NGN: '566',
  KES: '404',
  UGX: '800',
  GHS: '936',
  ZAR: '710',
};

function logInterswitchApiError(context: string, error: unknown): void {
  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError;
    console.error(`[Interswitch] ${context} failed`, {
      status: axiosError.response?.status,
      data: axiosError.response?.data,
      message: axiosError.message,
    });
    return;
  }

  console.error(`[Interswitch] ${context} failed`, error);
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

function normalizePath(path: string): string {
  if (!path.trim()) return '/';
  return path.startsWith('/') ? path : `/${path}`;
}

function withPath(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}${normalizePath(path)}`;
}

function isInterswitchHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.includes('interswitch');
  } catch {
    return false;
  }
}

function buildPassportTokenUrl(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  if (normalized.endsWith('/passport/oauth/token') || normalized.endsWith('/oauth/token')) {
    return normalized;
  }
  if (normalized.endsWith('/passport')) {
    return `${normalized}/oauth/token`;
  }
  return `${normalized}/passport/oauth/token`;
}

function getCheckoutBaseUrlCandidates(): string[] {
  const candidates = [
    env.INTERSWITCH_BASE_URL,
    'https://api-gateway.interswitchng.com',
    'https://sandbox.interswitchng.com',
  ]
    .filter((value): value is string => Boolean(value && value.trim()))
    .filter((value) => isInterswitchHost(value))
    .map((value) => normalizeBaseUrl(value));

  return Array.from(new Set(candidates));
}

function getPassportBaseUrlCandidates(): string[] {
  const candidates = [
    env.INTERSWITCH_PASSPORT_URL,
    env.INTERSWITCH_BASE_URL,
    'https://api-gateway.interswitchng.com',
    'https://sandbox.interswitchng.com',
  ]
    .filter((value): value is string => Boolean(value && value.trim()))
    .filter((value) => isInterswitchHost(value))
    .map((value) => normalizeBaseUrl(value));

  return Array.from(new Set(candidates));
}

export async function getAccessToken(): Promise<string> {
  try {
    const cachedToken = await redis.get(TOKEN_CACHE_KEY);
    if (cachedToken) {
      return cachedToken;
    }
  } catch (error) {
    console.warn('[Interswitch] Failed to read token from Redis cache', error);
  }

  const credentials = Buffer.from(
    `${env.INTERSWITCH_CLIENT_ID}:${env.INTERSWITCH_CLIENT_SECRET}`
  ).toString('base64');

  const passportBaseUrls = getPassportBaseUrlCandidates();

  try {
    let response: { data: OAuthTokenResponse } | null = null;
    let lastError: unknown = null;

    for (const passportBaseUrl of passportBaseUrls) {
      const tokenUrl = buildPassportTokenUrl(passportBaseUrl);
      try {
        response = await axios.post<OAuthTokenResponse>(
          tokenUrl,
          'grant_type=client_credentials&scope=profile',
          {
            timeout: 20000,
            headers: {
              Authorization: `Basic ${credentials}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
          }
        );
        break;
      } catch (error) {
        lastError = error;
        if (axios.isAxiosError(error)) {
          console.warn('[Interswitch] OAuth attempt failed', {
            tokenUrl,
            status: error.response?.status,
            message: error.message,
          });
        }
      }
    }

    if (!response) {
      throw lastError ?? new Error('PAYMENT_INIT_FAILED');
    }

    const token = response.data.access_token;
    const expiresIn = response.data.expires_in ?? 3600;
    const cacheTtl = Math.max(expiresIn - 60, 1);

    try {
      await redis.set(TOKEN_CACHE_KEY, token, 'EX', cacheTtl);
    } catch (error) {
      console.warn('[Interswitch] Failed to cache token in Redis', error);
    }

    return token;
  } catch (error) {
    logInterswitchApiError('OAuth token fetch', error);
    throw new Error('PAYMENT_INIT_FAILED');
  }
}

interface InitiatePaymentParams {
  amount: number; // amount in NGN
  userId: string;
  userEmail: string;
  transactionReference?: string;
}

export async function initiatePayment(
  params: InitiatePaymentParams
): Promise<{ paymentUrl: string; reference: string }> {
  const reference = params.transactionReference ?? nanoid(20);
  const amountInKobo = Math.round(params.amount * 100);
  const token = await getAccessToken();

  const checkoutBaseUrls = getCheckoutBaseUrlCandidates();
  const checkoutEndpointCandidates = [
    '/collections/api/v1/getcheckupurl',
    '/collections/api/v1/getcheckouturl',
  ];

  try {
    let response: { data: CheckoutResponse } | null = null;
    let lastError: unknown = null;

    outer: for (const baseUrl of checkoutBaseUrls) {
      for (const endpoint of checkoutEndpointCandidates) {
        const checkoutUrl = `${baseUrl}${endpoint}`;
        try {
          response = await axios.post<CheckoutResponse>(
            checkoutUrl,
            {
              merchantCode: env.INTERSWITCH_MERCHANT_CODE,
              payableCode: env.INTERSWITCH_PAY_ITEM_ID,
              amount: amountInKobo,
              redirectUrl: `${env.FRONTEND_URL}/dashboard/deposit/callback`,
              currencyCode: '566',
              customerId: params.userId,
              customerEmail: params.userEmail,
              transactionReference: reference,
              description: 'Axios Pay Wallet Deposit',
            },
            {
              timeout: 25000,
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
            }
          );
          break outer;
        } catch (error) {
          lastError = error;
          if (axios.isAxiosError(error)) {
            console.warn('[Interswitch] Checkout attempt failed', {
              checkoutUrl,
              status: error.response?.status,
              message: error.message,
            });
          }
        }
      }
    }

    if (!response) {
      throw lastError ?? new Error('PAYMENT_INIT_FAILED');
    }

    const paymentUrl =
      response.data.paymentUrl ??
      response.data.paymentLink ??
      response.data.checkoutUrl ??
      response.data.data?.paymentUrl ??
      response.data.data?.paymentLink ??
      response.data.data?.checkoutUrl;

    if (!paymentUrl) {
      console.error('[Interswitch] Checkout initiation returned empty payment URL', {
        data: response.data,
      });
      throw new Error('PAYMENT_INIT_FAILED');
    }

    return { paymentUrl, reference };
  } catch (error) {
    logInterswitchApiError('Checkout initiation', error);
    throw new Error('PAYMENT_INIT_FAILED');
  }
}

export type InterswitchTransactionStatus = 'PAID' | 'PENDING' | 'FAILED';

export interface InterswitchTransactionQueryResult {
  status: InterswitchTransactionStatus;
  amountInKobo: number | null;
  responseCode?: string;
  cardToken?: string;
}

function normalizeAmountInKobo(amount: unknown): number | null {
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    return Math.round(amount);
  }

  if (typeof amount === 'string') {
    const parsed = Number(amount);
    if (Number.isFinite(parsed)) {
      return Math.round(parsed);
    }
  }

  return null;
}

export async function queryTransaction(
  reference: string,
  amountInKobo: number
): Promise<InterswitchTransactionQueryResult> {
  const token = await getAccessToken();

  try {
    const response = await axios.get<QueryTransactionResponse>(
      `${env.INTERSWITCH_BASE_URL}/collections/api/v1/gettransaction.json`,
      {
        timeout: 25000,
        params: {
          merchantcode: env.INTERSWITCH_MERCHANT_CODE,
          transactionreference: reference,
          amount: amountInKobo,
        },
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    const responseCode = response.data.ResponseCode ?? response.data.responseCode;
    const normalizedStatus = (response.data.status || response.data.paymentStatus || '').toUpperCase();
    const queriedAmount = normalizeAmountInKobo(response.data.Amount ?? response.data.amount);
    const cardToken =
      response.data.cardToken ?? response.data.paymentToken ?? response.data.token;

    if (queriedAmount !== null && queriedAmount !== amountInKobo) {
      console.error('[Interswitch] Amount mismatch during requery', {
        reference,
        expectedAmountInKobo: amountInKobo,
        queriedAmountInKobo: queriedAmount,
      });
      void sendRateProvidersOutageEmail(
        env.ADMIN_EMAIL,
        `Interswitch amount mismatch detected\nreference=${reference}\nexpected=${amountInKobo}\nactual=${queriedAmount}`
      ).catch(() => {});
      return { status: 'FAILED', amountInKobo: queriedAmount, responseCode, cardToken };
    }

    if (responseCode === '00' || normalizedStatus === 'PAID' || normalizedStatus === 'SUCCESSFUL') {
      return { status: 'PAID', amountInKobo: queriedAmount, responseCode, cardToken };
    }

    if (
      responseCode === '09' ||
      normalizedStatus === 'PENDING' ||
      normalizedStatus === 'PROCESSING' ||
      normalizedStatus === 'IN_PROGRESS'
    ) {
      return { status: 'PENDING', amountInKobo: queriedAmount, responseCode, cardToken };
    }

    return { status: 'FAILED', amountInKobo: queriedAmount, responseCode, cardToken };
  } catch (error) {
    logInterswitchApiError('Transaction query', error);
    throw new Error('PAYMENT_INIT_FAILED');
  }
}

export async function tokeniseCard(userId: string, txnRef: string): Promise<string | null> {
  try {
    const transaction = await prisma.transaction.findUnique({
      where: { reference: txnRef },
    });
    if (!transaction || transaction.userId !== userId) {
      return null;
    }
    const metadata =
      transaction.metadata && typeof transaction.metadata === 'object' && !Array.isArray(transaction.metadata)
        ? (transaction.metadata as Record<string, unknown>)
        : null;
    const token = metadata?.cardToken;
    return typeof token === 'string' && token.trim().length > 0 ? token : null;
  } catch {
    return null;
  }
}

export async function chargeToken(
  _userId: string,
  amount: number,
  tokenValue: string
): Promise<{ success: boolean; reference: string }> {
  const token = await getAccessToken();
  const reference = nanoid(20);
  try {
    const response = await axios.post(
      `${env.INTERSWITCH_BASE_URL}/api/v1/recurring/charge`,
      {
        token: tokenValue,
        amount: Math.round(amount * 100),
        merchantCode: env.INTERSWITCH_MERCHANT_CODE,
        reference,
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      }
    );
    const status = String((response.data as { status?: string; responseCode?: string }).status || '').toUpperCase();
    const responseCode = String((response.data as { responseCode?: string }).responseCode || '');
    return {
      success: status === 'SUCCESS' || responseCode === '00',
      reference,
    };
  } catch (error) {
    logInterswitchApiError('Charge token', error);
    return { success: false, reference };
  }
}

export async function initiateRefund(
  transactionRef: string,
  amount: number,
  reason: string
): Promise<{ status: string; reference: string }> {
  const token = await getAccessToken();
  const response = await axios.post(
    `${env.INTERSWITCH_BASE_URL}/api/v1/refunds`,
    {
      transactionReference: transactionRef,
      amount,
      refundReason: reason,
    },
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    }
  );
  return {
    status: String((response.data as { status?: string }).status || 'PENDING'),
    reference: transactionRef,
  };
}

export async function createPaymentLink(
  userId: string,
  amount: number,
  description: string,
  expiresAt: Date
): Promise<{ reference: string; linkUrl: string }> {
  const reference = nanoid(20);
  const encoded = encodeURIComponent(`${description}-${userId}-${amount}-${expiresAt.toISOString()}`);
  return {
    reference,
    linkUrl: `${env.FRONTEND_URL}/pay/${encoded}`,
  };
}

export async function getBankList(params?: {
  countryCode?: string;
  currency?: string;
}): Promise<Array<{ code: string; name: string }>> {
  const token = await getAccessToken();
  const requestParams =
    params?.countryCode || params?.currency
      ? {
          countryCode: params?.countryCode,
          currencyCode: params?.currency ? TRANSFER_CURRENCY_CODE[params.currency] ?? params.currency : undefined,
        }
      : undefined;

  const bankEndpointCandidates = [
    withPath(env.INTERSWITCH_TRANSFER_BASE_URL, env.INTERSWITCH_TRANSFER_INSTITUTIONS_PATH),
    withPath(env.INTERSWITCH_TRANSFER_BASE_URL, '/api/v1/banks'),
    withPath(env.INTERSWITCH_TRANSFER_BASE_URL, '/api/v1/transfers/receiving-institutions'),
    withPath(env.INTERSWITCH_TRANSFER_BASE_URL, '/api/v1/receiving-institutions'),
  ];

  let lastError: unknown = null;
  for (const endpoint of Array.from(new Set(bankEndpointCandidates))) {
    try {
      const response = await axios.get(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
        params: requestParams,
      });

      const payload = response.data as {
        data?: Array<{ code?: string; name?: string; bankCode?: string; bankName?: string }>;
        banks?: Array<{ code?: string; name?: string; bankCode?: string; bankName?: string }>;
        institutions?: Array<{ code?: string; name?: string; bankCode?: string; bankName?: string }>;
      };
      const institutions = payload.data || payload.banks || payload.institutions || [];
      const normalized = institutions
        .map((bank) => ({
          code: String(bank.code || bank.bankCode || '').trim(),
          name: String(bank.name || bank.bankName || '').trim(),
        }))
        .filter((bank) => bank.code && bank.name);

      if (normalized.length > 0) {
        return normalized;
      }
    } catch (error) {
      lastError = error;
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 404) {
          continue;
        }
        throw error;
      }
      throw error;
    }
  }

  if (axios.isAxiosError(lastError) && lastError.response?.status === 404) {
    throw new Error('INSTITUTION_LIST_UNAVAILABLE');
  }

  if (lastError) {
    throw lastError;
  }

  throw new Error('INSTITUTION_LIST_UNAVAILABLE');
}

export async function resolveAccount(
  bankCode: string,
  accountNumber: string,
  params?: {
    countryCode?: string;
    currency?: string;
  }
): Promise<{ accountName: string; bankName?: string; canCredit: boolean }> {
  const token = await getAccessToken();
  const endpoint = withPath(env.INTERSWITCH_TRANSFER_BASE_URL, env.INTERSWITCH_TRANSFER_NAME_ENQUIRY_PATH);
  const response = await axios.post(
    endpoint,
    {
      bankCode,
      accountNumber,
      countryCode: params?.countryCode,
      currencyCode: params?.currency ? TRANSFER_CURRENCY_CODE[params.currency] ?? params.currency : undefined,
    },
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    }
  );
  const responseData = response.data as {
    accountName?: string;
    bankName?: string;
    institutionName?: string;
    canCredit?: boolean;
    data?: {
      accountName?: string;
      bankName?: string;
      institutionName?: string;
      canCredit?: boolean;
    };
  };
  const accountName = String(responseData.accountName || responseData.data?.accountName || '');
  if (!accountName) {
    throw new Error('PAYMENT_INIT_FAILED');
  }
  const bankName = String(responseData.bankName || responseData.institutionName || responseData.data?.bankName || responseData.data?.institutionName || '').trim() || undefined;
  return {
    accountName,
    bankName,
    canCredit: responseData.canCredit ?? responseData.data?.canCredit ?? true,
  };
}

export interface SendMoneyParams {
  beneficiaryBankCode: string;
  beneficiaryAccountNumber: string;
  beneficiaryAccountName: string;
  amount: number;
  narration?: string;
  senderName: string;
  senderCurrency?: string;
  countryCode?: string;
}

export async function sendMoney(
  _userId: string,
  params: SendMoneyParams
): Promise<{ status: 'SUCCESS' | 'FAILED' | 'PROCESSING'; reference: string }> {
  const token = await getAccessToken();
  const reference = nanoid(20);
  const endpoint = withPath(env.INTERSWITCH_TRANSFER_BASE_URL, env.INTERSWITCH_TRANSFER_SINGLE_TRANSFER_PATH);
  const response = await axios.post(
    endpoint,
    {
      beneficiaryBankCode: params.beneficiaryBankCode,
      beneficiaryAccountNumber: params.beneficiaryAccountNumber,
      beneficiaryAccountName: params.beneficiaryAccountName,
      amount: Math.round(params.amount * 100),
      narration: params.narration || 'Axios Pay Wallet Withdrawal',
      senderName: params.senderName,
      countryCode: params.countryCode,
      currencyCode: params.senderCurrency
        ? TRANSFER_CURRENCY_CODE[params.senderCurrency] ?? params.senderCurrency
        : undefined,
      reference,
    },
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    }
  );
  const status = String((response.data as { status?: string }).status || '').toUpperCase();
  if (status === 'SUCCESS' || status === 'COMPLETED') {
    return {
      status: 'SUCCESS',
      reference,
    };
  }
  if (status === 'PENDING' || status === 'PROCESSING' || status === 'IN_PROGRESS') {
    return {
      status: 'PROCESSING',
      reference,
    };
  }
  return {
    status: 'FAILED',
    reference,
  };
}

export function verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
  if (!signature) {
    return false;
  }

  const expected = crypto
    .createHmac('sha512', env.INTERSWITCH_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

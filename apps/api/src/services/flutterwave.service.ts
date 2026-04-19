import axios, { AxiosError, AxiosRequestConfig, Method } from 'axios';
import { clearAccessToken, getAuthHeaders } from './flutterwave.auth';
import { env } from '../config/env';

const FLUTTERWAVE_BASE_URL = env.FLUTTERWAVE_BASE_URL;

interface FlutterwaveResponse<T> {
  status: string;
  message?: string;
  data: T;
}

interface TransferPayload {
  accountBank: string;
  accountNumber: string;
  amount: number;
  currency: string;
  narration?: string;
  reference: string;
  debitCurrency?: string;
}

function logFlutterwaveApiError(context: string, error: unknown): void {
  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError;
    console.error(`[Flutterwave] ${context} failed`, {
      status: axiosError.response?.status,
      data: axiosError.response?.data,
      message: axiosError.message,
    });
    return;
  }

  console.error(`[Flutterwave] ${context} failed`, error);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function requestWithRetry<T>(context: string, config: AxiosRequestConfig): Promise<T> {
  let serverRetries = 0;
  let unauthorizedRetried = false;

  while (true) {
    const headers = await getAuthHeaders();

    try {
      const response = await axios.request<T>({
        ...config,
        baseURL: FLUTTERWAVE_BASE_URL,
        timeout: 25000,
        headers: {
          ...headers,
          ...(config.headers || {}),
        },
      });
      return response.data;
    } catch (error) {
      if (!axios.isAxiosError(error)) {
        logFlutterwaveApiError(context, error);
        throw new Error('PAYMENT_INIT_FAILED');
      }

      const status = error.response?.status;

      if (status === 401 && !unauthorizedRetried) {
        unauthorizedRetried = true;
        await clearAccessToken();
        continue;
      }

      if (status && status >= 500 && status < 600 && serverRetries < 3) {
        const delayMs = Math.pow(2, serverRetries) * 100;
        serverRetries += 1;
        await wait(delayMs);
        continue;
      }

      if (status && status >= 400 && status < 500 && status !== 401) {
        logFlutterwaveApiError(context, error);
        throw error;
      }

      logFlutterwaveApiError(context, error);
      throw new Error('PAYMENT_INIT_FAILED');
    }
  }
}

export async function initializeCollection(
  userId: string,
  amount: number,
  currency: string,
  email: string,
  redirectUrl: string
): Promise<{ paymentLink: string; txRef: string }> {
  const txRef = `AXPAY-${userId}-${Date.now()}`;
  const data = await requestWithRetry<FlutterwaveResponse<{ link?: string }>>('Collection initialization', {
    method: 'POST' as Method,
    url: '/payments',
    data: {
      amount,
      currency,
      email,
      redirect_url: redirectUrl,
      tx_ref: txRef,
      customer: { email },
      customizations: { title: 'Axios Pay', logo: '' },
    },
  });

  return {
    paymentLink: data.data?.link || '',
    txRef,
  };
}

export async function resolveAccount(
  accountNumber: string,
  bankCode: string,
  country: string
): Promise<{ accountName: string; accountNumber: string }> {
  const data = await requestWithRetry<FlutterwaveResponse<{ account_name?: string; account_number?: string }>>(
    'Account resolve',
    {
      method: 'POST' as Method,
      url: '/accounts/resolve',
      data: {
        account_number: accountNumber,
        account_bank: bankCode,
        country,
      },
    }
  );

  const accountName = data.data?.account_name;
  const resolvedAccountNumber = data.data?.account_number || accountNumber;

  if (!accountName) {
    throw new Error('PAYMENT_INIT_FAILED');
  }

  return {
    accountName,
    accountNumber: resolvedAccountNumber,
  };
}

export async function initiateTransfer(payload: TransferPayload): Promise<{ transferId: string; status: string; reference: string }> {
  const data = await requestWithRetry<FlutterwaveResponse<{ id?: number | string; status?: string; reference?: string }>>(
    'Transfer initiation',
    {
      method: 'POST' as Method,
      url: '/transfers',
      data: {
        account_bank: payload.accountBank,
        account_number: payload.accountNumber,
        amount: payload.amount,
        currency: payload.currency,
        narration: payload.narration,
        reference: payload.reference,
        debit_currency: payload.debitCurrency,
      },
    }
  );

  return {
    transferId: String(data.data?.id || payload.reference),
    status: String(data.data?.status || 'NEW'),
    reference: String(data.data?.reference || payload.reference),
  };
}

export async function getTransferStatus(transferId: string): Promise<unknown> {
  return requestWithRetry<unknown>('Transfer status', {
    method: 'GET' as Method,
    url: `/transfers/${encodeURIComponent(transferId)}`,
  });
}

export async function getBanks(country: string): Promise<Array<{ id: string; code: string; name: string }>> {
  const data = await requestWithRetry<FlutterwaveResponse<Array<{ id?: number | string; code?: string; name?: string }>>>(
    'Banks list',
    {
      method: 'GET' as Method,
      url: `/banks/${encodeURIComponent(country.toUpperCase())}`,
    }
  );

  const banks = Array.isArray(data.data) ? data.data : [];
  return banks
    .filter((bank) => bank.code && bank.name)
    .map((bank) => ({
      id: String(bank.id || bank.code),
      code: String(bank.code),
      name: String(bank.name),
    }));
}

export async function verifyPayment(transactionId: string): Promise<unknown> {
  return requestWithRetry<unknown>('Payment verification', {
    method: 'GET' as Method,
    url: `/transactions/${encodeURIComponent(transactionId)}/verify`,
  });
}

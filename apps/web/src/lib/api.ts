'use client';
import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';

const CONFIGURED_API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
const LOCAL_API_BASE_URL = (process.env.NEXT_PUBLIC_API_LOCAL_URL ?? 'http://localhost:8080').replace(/\/+$/, '');
const API_V1_PREFIX = '/api/v1';
const API_PREFIX = '/api';
let cachedApiBaseUrl: string | null = null;

const resolveApiBaseUrl = (): string => {
  if (cachedApiBaseUrl !== null) {
    return cachedApiBaseUrl;
  }

  if (CONFIGURED_API_BASE_URL) {
    cachedApiBaseUrl = CONFIGURED_API_BASE_URL;
    return cachedApiBaseUrl;
  }

  if (typeof window !== 'undefined') {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      cachedApiBaseUrl = LOCAL_API_BASE_URL;
      return cachedApiBaseUrl;
    }
    cachedApiBaseUrl = window.location.origin;
    return cachedApiBaseUrl;
  }

  return '';
};

const createJsonClient = (): AxiosInstance =>
  axios.create({
    ...(CONFIGURED_API_BASE_URL ? { baseURL: CONFIGURED_API_BASE_URL } : {}),
    withCredentials: true,
    headers: { 'Content-Type': 'application/json' },
  });

const withPrefix = (prefix: string, path: string): string => {
  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return normalizedPath.startsWith(`${prefix}/`) || normalizedPath === prefix
    ? normalizedPath
    : `${prefix}${normalizedPath}`;
};

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value: string) => void;
  reject: (reason?: unknown) => void;
}> = [];

function processQueue(error: unknown, token: string | null): void {
  failedQueue.forEach((p) => {
    if (error) p.reject(error);
    else p.resolve(token!);
  });
  failedQueue = [];
}

export const apiClient: AxiosInstance = createJsonClient();
export const fundingClient: AxiosInstance = createJsonClient();
const refreshClient: AxiosInstance = createJsonClient();

// Request interceptor — attach access token
apiClient.interceptors.request.use((config) => {
  config.baseURL = config.baseURL || resolveApiBaseUrl();

  if (config.url) {
    config.url = withPrefix(API_V1_PREFIX, config.url);
  }

  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('axiospay-auth');
      if (stored) {
        const parsed = JSON.parse(stored);
        const token = parsed?.state?.accessToken;
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
      }
    } catch {
      // ignore
    }
  }
  return config;
});

fundingClient.interceptors.request.use((config) => {
  config.baseURL = config.baseURL || resolveApiBaseUrl();

  if (config.url) {
    config.url = withPrefix(API_PREFIX, config.url);
  }
  return config;
});

// Response interceptor — handle 401 and token refresh
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };

    if (
      error.response?.status === 401 &&
      error.response?.data?.error === 'TOKEN_EXPIRED' &&
      !originalRequest._retry
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          if (originalRequest.headers) {
            originalRequest.headers['Authorization'] = `Bearer ${token}`;
          }
          return apiClient(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const stored = localStorage.getItem('axiospay-auth');
        const parsed = stored ? JSON.parse(stored) : null;
        const refreshToken = parsed?.state?.refreshToken;

        if (!refreshToken) throw new Error('No refresh token');

        refreshClient.defaults.baseURL = resolveApiBaseUrl();
        const response = await refreshClient.post(withPrefix(API_V1_PREFIX, '/auth/refresh'), { refreshToken });
        const { accessToken: newAccessToken, refreshToken: newRefreshToken } = response.data;

        // Update store
        const { useAuthStore } = await import('@/store/authStore');
        const store = useAuthStore.getState();
        store.setAccessToken(newAccessToken);
        if (store.user) {
          store.setAuth(store.user, newAccessToken, newRefreshToken);
        }

        processQueue(null, newAccessToken);

        if (originalRequest.headers) {
          originalRequest.headers['Authorization'] = `Bearer ${newAccessToken}`;
        }
        return apiClient(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        const { useAuthStore } = await import('@/store/authStore');
        useAuthStore.getState().clearAuth();
        if (typeof window !== 'undefined') {
          window.location.href = '/login';
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export const api = {
  auth: {
    register: (data: unknown, config?: AxiosRequestConfig) => apiClient.post('/auth/register', data, config),
    acceptTerms: (data: unknown) => apiClient.post('/auth/accept-terms', data),
    submitKYC: (data: unknown) => apiClient.post('/auth/submit-kyc', data),
    login: (data: unknown) => apiClient.post('/auth/login', data),
    refresh: (data: unknown) => apiClient.post('/auth/refresh', data),
    logout: (data: unknown) => apiClient.post('/auth/logout', data),
    forgotPassword: (data: unknown) => apiClient.post('/auth/forgot-password', data),
    resetPassword: (data: unknown) => apiClient.post('/auth/reset-password', data),
    verify2FA: (data: unknown) => apiClient.post('/auth/2fa/verify', data),
  },
  users: {
    getMe: () => apiClient.get('/users/me'),
    updateMe: (data: unknown) => apiClient.patch('/users/me', data),
    updateLimits: (data: unknown) => apiClient.patch('/users/limits', data),
    freeze: (data: unknown) => apiClient.post('/users/freeze', data),
    requestUnfreezeOtp: () => apiClient.post('/users/unfreeze/request-otp'),
    unfreeze: (data: unknown) => apiClient.post('/users/unfreeze', data),
  },
  kyc: {
    requirements: () => apiClient.get('/kyc/requirements'),
    status: () => apiClient.get('/kyc/status'),
    verifyIdentity: (data: unknown) => apiClient.post('/kyc/verify-identity', data),
  },
  wallets: {
    getAll: () => apiClient.get('/wallets'),
    initiateDeposit: (data: unknown) => apiClient.post('/wallets/deposit/initiate', data),
    verifyDeposit: (reference: string) => apiClient.get(`/wallets/deposit/verify/${reference}`),
    swap: (data: unknown, pinToken?: string) =>
      apiClient.post('/wallets/swap', data, {
        headers: pinToken ? { 'X-Pin-Token': pinToken } : undefined,
      }),
    getTransactions: (params?: Record<string, unknown>) => apiClient.get('/wallets/transactions', { params }),
    getTransaction: (id: string) => apiClient.get(`/wallets/transactions/${id}`),
    createRecurring: (data: unknown) => apiClient.post('/wallets/recurring', data),
    listRecurring: () => apiClient.get('/wallets/recurring'),
    cancelRecurring: (id: string) => apiClient.delete(`/wallets/recurring/${id}`),
    requestRefund: (data: unknown) => apiClient.post('/wallets/refund', data),
    createPaymentLink: (data: unknown) => apiClient.post('/wallets/payment-links', data),
    listPaymentLinks: () => apiClient.get('/wallets/payment-links'),
    deactivatePaymentLink: (id: string) => apiClient.delete(`/wallets/payment-links/${id}`),
    getBanks: (params?: { countryCode?: string; currency?: string }) =>
      apiClient.get('/wallets/transfers/banks', { params }),
    resolveBankAccount: (data: unknown) => apiClient.post('/wallets/transfers/resolve', data),
    verifyBankAccount: (data: unknown) => apiClient.post('/wallets/transfers/verify-bank-account', data),
    sendTransfer: (data: TransferRequest, pinToken?: string) =>
      apiClient.post('/wallets/transfers/bank', data, {
        headers: pinToken ? { 'X-Pin-Token': pinToken } : undefined,
      }),
    sendTransferViaCard: (data: CardTransferRequest) =>
      apiClient.post('/wallets/transfers/send-card', data),
    transferToAxiosUser: (data: InternalTransferRequest, pinToken?: string) =>
      apiClient.post('/wallets/transfers/internal', data, {
        headers: pinToken ? { 'X-Pin-Token': pinToken } : undefined,
      }),
    transferToAxiosUsername: (data: InternalTransferRequest, pinToken?: string) =>
      apiClient.post('/wallets/transfers/username', data, {
        headers: pinToken ? { 'X-Pin-Token': pinToken } : undefined,
      }),
    generatePaycode: (data: unknown) => apiClient.post('/wallets/paycodes', data),
    listPaycodes: () => apiClient.get('/wallets/paycodes'),
  },
  payments: {
    initiateInterswitch: (data: {
      amount: number;
      email: string;
      fullName?: string;
      name?: string;
      currency?: string;
      userId?: string;
    }) => apiClient.post('/payments/interswitch/init', data),
    verifyInterswitch: (data: {
      txnRef: string;
      expectedAmountMinor?: number;
      checkoutResponse?: unknown;
    }) => apiClient.post('/payments/interswitch/verify', data),
  },
  transfers: {
    fetchBanks: (country: string) => apiClient.get('/transfers/banks', { params: { country } }),
    resolveAccount: (data: {
      accountNumber: string;
      bankCode: string;
      country: string;
    }) => apiClient.post('/transfers/initiate', data),
    initiateTransfer: (data: {
      amount: number;
      sourceCurrency: 'NGN' | 'UGX' | 'KES' | 'GHS' | 'ZAR';
      destinationCurrency: 'NGN' | 'UGX' | 'KES' | 'GHS' | 'ZAR';
      accountNumber: string;
      bankCode: string;
      bankName?: string;
      country: string;
      narration?: string;
    }) => apiClient.post('/transfers/initiate', data),
    confirmTransfer: (previewId: string, pin: string) =>
      apiClient.post('/transfers/confirm', { previewId, transactionPin: pin }),
  },
  rates: {
    getAll: () => apiClient.get('/rates'),
    getRate: (from: string, to: string) => apiClient.get(`/rates/${from}/${to}`),
    getHealth: () => apiClient.get('/rates/health'),
    refreshAll: () => apiClient.post('/rates/refresh'),
  },
  pin: {
    set: (data: unknown) => apiClient.post('/pin/set', data),
    verify: (data: unknown) => apiClient.post('/pin/verify', data),
    change: (data: unknown) => apiClient.post('/pin/change', data),
  },
  twoFactor: {
    setup: () => apiClient.post('/2fa/setup'),
    enable: (data: unknown) => apiClient.post('/2fa/enable', data),
    verify: (data: unknown) => apiClient.post('/2fa/verify', data),
    disable: (data: unknown) => apiClient.post('/2fa/disable', data),
  },
  bills: {
    airtime: (data: unknown, pinToken?: string) =>
      apiClient.post('/bills/airtime', data, {
        headers: pinToken ? { 'X-Pin-Token': pinToken } : undefined,
      }),
    categories: () => apiClient.get('/bills/categories'),
    billers: (categoryId: string) => apiClient.get(`/bills/billers/${categoryId}`),
    validate: (data: unknown) => apiClient.post('/bills/validate', data),
    pay: (data: unknown, pinToken?: string) =>
      apiClient.post('/bills/pay', data, {
        headers: pinToken ? { 'X-Pin-Token': pinToken } : undefined,
      }),
  },
  otp: {
    request: (data: { customerPhone: string; transactionReference: string; amount: number }) =>
      apiClient.post('/otp/request', data),
    verify: (data: { sessionToken: string; otp: string; transactionReference: string }) =>
      apiClient.post('/otp/verify', data),
    resend: (data: { sessionToken?: string; customerPhone: string; transactionReference: string; amount: number }) =>
      apiClient.post('/otp/resend', data),
  },
  funding: {
    fundWallet: (data: { amount: number; email?: string; fullName?: string; name?: string }) =>
      fundingClient.post('/funding/initiate', data),
    verifyFunding: (data: { txnRef?: string; reference?: string; expectedAmountMinor?: number; checkoutResponse?: unknown }) =>
      fundingClient.post('/funding/verify', data),
  },
};

interface TransferRequest {
  senderCurrency?: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  amount: number;
  narration?: string;
  countryCode?: string;
  currency?: string;
}

interface CardTransferRequest {
  bankCode: string;
  accountNumber: string;
  accountName: string;
  amount: number;
  narration?: string;
  countryCode?: string;
  currency?: string;
}

interface InternalTransferRequest {
  recipientUsername?: string;
  recipientEmail?: string;
  amount: number;
  narration?: string;
  senderCurrency?: string;
}

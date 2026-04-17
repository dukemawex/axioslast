import axios, { AxiosInstance } from 'axios';
import crypto from 'crypto';
import { env } from '../config/env';

interface TokenResponse {
  access_token: string;
  expires_in: number;
}

interface VerifyResponse {
  ResponseCode?: string;
  ResponseDescription?: string;
  Amount?: number | string;
  responseCode?: string;
  responseDescription?: string;
  amount?: number | string;
}

export class PaymentException extends Error {
  public statusCode: number;
  public raw?: unknown;

  constructor(message: string, statusCode = 502, raw?: unknown) {
    super(message);
    this.name = 'PaymentException';
    this.statusCode = statusCode;
    this.raw = raw;
  }
}

export class PaymentService {
  private client: AxiosInstance;
  private accessToken: string | null = null;
  private tokenExpiry = 0;

  constructor() {
    this.client = axios.create({
      baseURL: env.INTERSWITCH_BASE_URL,
      timeout: 30_000,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });

    this.client.interceptors.request.use(async (config) => {
      const token = await this.getAccessToken();
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
      return config;
    });

    this.client.interceptors.response.use(
      (response) => response,
      (error: unknown) => {
        const axiosError = error as {
          message?: string;
          response?: {
            status?: number;
            data?: { message?: string };
          };
        };

        const status = axiosError.response?.status ?? 502;
        const message =
          axiosError.response?.data?.message || axiosError.message || 'Interswitch request failed';

        throw new PaymentException(
          `Interswitch API error [${status}]: ${message}`,
          status,
          axiosError.response?.data
        );
      }
    );
  }

  private async getAccessToken(): Promise<string> {
    try {
      const now = Date.now();
      if (this.accessToken && now < this.tokenExpiry) {
        return this.accessToken;
      }

      const credentials = Buffer.from(
        `${env.INTERSWITCH_CLIENT_ID}:${env.INTERSWITCH_CLIENT_SECRET}`
      ).toString('base64');
      const tokenUrl = `${env.INTERSWITCH_BASE_URL}/passport/oauth/token`;

      console.log('[Interswitch] → Fetching token from:', tokenUrl);

      const response = await axios.post<TokenResponse>(
        tokenUrl,
        'grant_type=client_credentials',
        {
          headers: {
            Authorization: `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          timeout: 30_000,
        }
      );

      this.accessToken = response.data.access_token;
      this.tokenExpiry = now + Math.max((response.data.expires_in - 60) * 1000, 60_000);
      console.log('[Interswitch] → Token fetch success');
      return this.accessToken;
    } catch (error: unknown) {
      const axiosError = error as {
        response?: { status?: number; data?: unknown };
        message?: string;
      };

      console.error('[Interswitch] ✗ Token fetch failed:', axiosError.message || 'Unknown error');
      console.error('[Interswitch] ✗ Token fetch details:', {
        status: axiosError.response?.status,
        body: axiosError.response?.data,
      });

      throw new PaymentException(
        `Interswitch authentication failed [${axiosError.response?.status ?? 'unknown'}]: ${
          axiosError.message || 'Unable to obtain access token'
        }`,
        502,
        axiosError.response?.data ?? error
      );
    }
  }

  generateTransactionRef(): string {
    const timestamp = Date.now().toString();
    const random = crypto.randomBytes(8).toString('hex');
    return `TXN-${timestamp}-${random}`.toUpperCase();
  }

  generateHash(transactionRef: string, amountInKobo: number): string {
    const raw = `${transactionRef}${env.INTERSWITCH_MERCHANT_CODE}${env.INTERSWITCH_PAY_ITEM_ID}${amountInKobo}${env.INTERSWITCH_CLIENT_ID}`;
    return crypto.createHash('sha512').update(raw).digest('hex');
  }

  async initiatePayment(data: {
    amount: number;
    email: string;
    customerId: string;
    description: string;
    callbackUrl: string;
  }): Promise<{ transactionRef: string; paymentUrl: string; amountInKobo: number }> {
    try {
      console.log('[Interswitch] → Initiating payment, email:', data.email);

      await this.getAccessToken();

      const transactionRef = this.generateTransactionRef();
      const amountInKobo = Math.round(data.amount * 100);
      const hash = this.generateHash(transactionRef, amountInKobo);

      const paymentUrl = new URL(`${env.INTERSWITCH_BASE_URL}/collections/api/v1/pay`);

      const params: Record<string, string> = {
        merchantCode: env.INTERSWITCH_MERCHANT_CODE,
        payItemID: env.INTERSWITCH_PAY_ITEM_ID,
        amount: amountInKobo.toString(),
        siteRedirectURL: data.callbackUrl,
        transactionReference: transactionRef,
        currencyCode: env.INTERSWITCH_CURRENCY,
        customerEmail: data.email,
        customerID: data.customerId,
        payItemName: data.description,
        hash,
        mode: env.NODE_ENV === 'production' ? '00' : 'TEST',
      };

      Object.entries(params).forEach(([key, value]) => {
        paymentUrl.searchParams.set(key, value);
      });

      console.log('[Interswitch] → Payment URL built successfully');

      return {
        transactionRef,
        paymentUrl: paymentUrl.toString(),
        amountInKobo,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown payment initiation error';
      console.error('[Interswitch] ✗ Payment initiation failed:', message);
      throw new PaymentException(`Payment initiation failed: ${message}`, 502, error);
    }
  }

  async verifyPayment(transactionRef: string, amountInKobo: number): Promise<{
    success: boolean;
    responseCode: string;
    description: string;
    amount: number;
    raw: unknown;
  }> {
    try {
      console.log('[Interswitch] → Verifying payment, ref:', transactionRef);

      const hash = this.generateHash(transactionRef, amountInKobo);

      const response = await this.client.get<VerifyResponse>('/collections/api/v1/gettransaction.json', {
        params: {
          merchantcode: env.INTERSWITCH_MERCHANT_CODE,
          transactionreference: transactionRef,
          amount: amountInKobo,
        },
        headers: { hash },
      });

      const responseCode = response.data.ResponseCode || response.data.responseCode || '96';
      const description =
        response.data.ResponseDescription || response.data.responseDescription || 'Unknown response';
      const amount = Number(response.data.Amount || response.data.amount || amountInKobo);

      console.log('[Interswitch] → Payment verification success');

      return {
        success: responseCode === '00',
        responseCode,
        description,
        amount,
        raw: response.data,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown verification error';
      console.error('[Interswitch] ✗ Payment verification failed:', message);
      throw new PaymentException(`Payment verification failed: ${message}`, 502, error);
    }
  }
}

export const paymentService = new PaymentService();

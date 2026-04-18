import axios from 'axios';
import crypto from 'crypto';
import { Decimal } from 'decimal.js';
import type { InterswitchFundingStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';

export class PaymentException extends Error {
  public statusCode: number;
  public code: string;
  public raw?: unknown;

  constructor(message: string, statusCode = 502, code = 'PAYMENT_ERROR', raw?: unknown) {
    super(message);
    this.name = 'PaymentException';
    this.statusCode = statusCode;
    this.code = code;
    this.raw = raw;
  }
}

interface InitPaymentInput {
  userId: string;
  email: string;
  fullName: string;
  amountMajor: number;
  currency?: string;
}

interface VerifyPaymentInput {
  userId: string;
  txnRef: string;
  expectedAmountMinor?: number;
  checkoutResponse?: unknown;
}

interface RequeryResponse {
  ResponseCode?: string;
  ResponseDescription?: string;
  Amount?: number | string;
  MerchantReference?: string;
  TransactionReference?: string;
  PaymentReference?: string;
  RetrievalReferenceNumber?: string;
  responseCode?: string;
  responseDescription?: string;
  amount?: number | string;
  merchantReference?: string;
  transactionReference?: string;
  paymentReference?: string;
  retrievalReferenceNumber?: string;
}

export interface InitPaymentResult {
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

export interface VerifyPaymentResult {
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

const VERIFY_PATH = '/collections/api/v1/gettransaction.json';
// Official Interswitch code for transactions awaiting final provider confirmation.
const INTERSWITCH_PENDING_RESPONSE_CODE = '09';

const INTEGRATION_MODE = env.INTERSWITCH_MODE;

const VERIFY_BASE_URL = INTEGRATION_MODE === 'LIVE' ? 'https://webpay.interswitchng.com' : 'https://qa.interswitchng.com';
const HOSTED_BASE_URL =
  INTEGRATION_MODE === 'LIVE' ? 'https://newwebpay.interswitchng.com' : 'https://newwebpay.qa.interswitchng.com';

const sanitizeCurrencyNumericCode = (raw?: string): string => {
  const cleaned = (raw || '').trim();
  return /^\d{3}$/.test(cleaned) ? cleaned : '566';
};

const CURRENCY_NUMERIC_CODE = sanitizeCurrencyNumericCode(env.INTERSWITCH_CURRENCY);

function toMinorUnits(amountMajor: number): number {
  return new Decimal(amountMajor).mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

function generateTransactionRef(): string {
  const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `AXIOSPAY-${Date.now()}-${randomHex}`;
}

function normalizeRequeryPayload(payload: RequeryResponse) {
  const pickFirstString = (...values: Array<unknown>): string =>
    values.find((value): value is string => typeof value === 'string' && value.trim().length > 0) || '';

  const responseCode = payload.ResponseCode || payload.responseCode || '';
  const responseDescription = payload.ResponseDescription || payload.responseDescription || '';
  const amount = Number(payload.Amount ?? payload.amount ?? 0);
  const merchantReference = pickFirstString(
    payload.MerchantReference,
    payload.merchantReference,
    payload.TransactionReference,
    payload.transactionReference
  );
  const paymentReference = pickFirstString(payload.PaymentReference, payload.paymentReference);
  const retrievalReferenceNumber = pickFirstString(
    payload.RetrievalReferenceNumber,
    payload.retrievalReferenceNumber
  );

  return {
    responseCode,
    responseDescription,
    amount,
    merchantReference,
    paymentReference,
    retrievalReferenceNumber,
  };
}

function mergeMetadata(metadata: unknown, update: Record<string, unknown>): Prisma.InputJsonValue {
  const base = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? (metadata as Record<string, unknown>)
    : {};
  return { ...base, ...update } as Prisma.InputJsonValue;
}

function toJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function mapStatus(status: InterswitchFundingStatus): 'success' | 'failed' | 'unverified' | 'pending' | 'cancelled' {
  if (status === 'SUCCESS') return 'success';
  if (status === 'CANCELLED') return 'cancelled';
  if (status === 'FAILED') return 'failed';
  if (status === 'UNVERIFIED') return 'unverified';
  return 'pending';
}

function isCheckoutCancelledSignal(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  const body = payload as Record<string, unknown>;
  const probe = [
    body.status,
    body.responseCode,
    body.response_code,
    body.message,
    body.description,
    body.event,
  ]
    .map((item) => String(item || '').toLowerCase())
    .join(' ');

  return probe.includes('cancel') || probe.includes('close');
}

function buildRedirectCheckoutUrl(params: {
  merchantCode: string;
  payItemId: string;
  payItemName: string;
  txnRef: string;
  amountMinor: number;
  currency: string;
  customerEmail: string;
  customerName: string;
  redirectUrl: string;
  mode: 'TEST' | 'LIVE';
}): string {
  const search = new URLSearchParams({
    merchant_code: params.merchantCode,
    pay_item_id: params.payItemId,
    pay_item_name: params.payItemName,
    txn_ref: params.txnRef,
    amount: String(params.amountMinor),
    currency: params.currency,
    cust_email: params.customerEmail,
    cust_name: params.customerName,
    site_redirect_url: params.redirectUrl,
    mode: params.mode,
  });
  return `${HOSTED_BASE_URL}/collections/w/pay?${search.toString()}`;
}

async function requeryPayment(txnRef: string, amountMinor: number): Promise<RequeryResponse> {
  const response = await axios.get<RequeryResponse>(`${VERIFY_BASE_URL}${VERIFY_PATH}`, {
    params: {
      merchantcode: env.INTERSWITCH_MERCHANT_CODE,
      transactionreference: txnRef,
      amount: amountMinor,
    },
    timeout: 30_000,
    headers: {
      Accept: 'application/json',
    },
  });

  return response.data;
}

/**
 * Builds a non-secret diagnostic URL for verify logs so operators can replay
 * the exact requery path/params when troubleshooting provider responses.
 */
function buildRequeryUrl(txnRef: string, amountMinor: number): string {
  const url = new URL(`${VERIFY_BASE_URL}${VERIFY_PATH}`);
  url.searchParams.set('merchantcode', env.INTERSWITCH_MERCHANT_CODE);
  url.searchParams.set('transactionreference', txnRef);
  url.searchParams.set('amount', String(amountMinor));
  return url.toString();
}

export class PaymentService {
  async initializeInterswitchPayment(input: InitPaymentInput): Promise<InitPaymentResult> {
    if (!env.INTERSWITCH_MERCHANT_CODE || !env.INTERSWITCH_PAY_ITEM_ID) {
      throw new PaymentException('Interswitch merchant configuration is missing', 500, 'CONFIG_ERROR');
    }

    const amountMinor = toMinorUnits(input.amountMajor);
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
      throw new PaymentException('Invalid amount', 400, 'INVALID_AMOUNT');
    }

    const txnRef = generateTransactionRef();
    const payItemName = env.INTERSWITCH_PAY_ITEM_NAME || 'Wallet Funding';
    const redirectUrl = `${env.FRONTEND_URL}/deposit/callback?txnref=${encodeURIComponent(txnRef)}`;
    const redirectCheckoutUrl = buildRedirectCheckoutUrl({
      merchantCode: env.INTERSWITCH_MERCHANT_CODE,
      payItemId: env.INTERSWITCH_PAY_ITEM_ID,
      payItemName,
      txnRef,
      amountMinor,
      currency: input.currency || CURRENCY_NUMERIC_CODE,
      customerEmail: input.email,
      customerName: input.fullName,
      redirectUrl,
      mode: INTEGRATION_MODE,
    });

    const amountMajorDecimal = new Decimal(input.amountMajor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    console.info('[Interswitch][Init] creating pending payment', {
      userId: input.userId,
      txnRef,
      amountMajor: String(amountMajorDecimal),
      amountMinor,
      mode: INTEGRATION_MODE,
    });

    await prisma.$transaction(async (tx) => {
      await tx.interswitchPayment.create({
        data: {
          userId: input.userId,
          email: input.email,
          customerName: input.fullName,
          txnRef,
          provider: 'interswitch',
          amountMajor: amountMajorDecimal,
          amountMinor: BigInt(amountMinor),
          currency: input.currency || CURRENCY_NUMERIC_CODE,
          status: 'PENDING',
          rawInitPayload: {
            merchantCode: env.INTERSWITCH_MERCHANT_CODE,
            payItemId: env.INTERSWITCH_PAY_ITEM_ID,
            payItemName,
            txnRef,
            amountMinor,
            currency: input.currency || CURRENCY_NUMERIC_CODE,
            mode: INTEGRATION_MODE,
            redirectUrl,
            redirectCheckoutUrl,
            customerEmail: input.email,
            customerName: input.fullName,
          },
        },
      });

      await tx.transaction.create({
        data: {
          userId: input.userId,
          type: 'DEPOSIT',
          status: 'PENDING',
          fromCurrency: 'NGN',
          toCurrency: 'NGN',
          fromAmount: amountMajorDecimal,
          toAmount: amountMajorDecimal,
          exchangeRate: new Decimal(1),
          fee: new Decimal(0),
          reference: txnRef,
          narration: 'Wallet funding via Interswitch',
          metadata: {
            provider: 'interswitch',
            amountMinor,
            currency: input.currency || CURRENCY_NUMERIC_CODE,
            mode: INTEGRATION_MODE,
          },
        },
      });
    });

    return {
      merchantCode: env.INTERSWITCH_MERCHANT_CODE,
      payItemId: env.INTERSWITCH_PAY_ITEM_ID,
      payItemName,
      txnRef,
      amountMinor,
      currency: input.currency || CURRENCY_NUMERIC_CODE,
      customerEmail: input.email,
      customerName: input.fullName,
      mode: INTEGRATION_MODE,
      redirectUrl,
      redirectCheckoutUrl,
    };
  }

  async verifyInterswitchPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    const payment = await prisma.interswitchPayment.findUnique({
      where: { txnRef: input.txnRef },
    });

    if (!payment || payment.userId !== input.userId) {
      throw new PaymentException('Transaction not found', 404, 'TRANSACTION_NOT_FOUND');
    }
    console.info('[Interswitch][Verify] verification started', {
      txnRef: payment.txnRef,
      userId: payment.userId,
      expectedAmountMinor: input.expectedAmountMinor ?? Number(payment.amountMinor),
      currentStatus: payment.status,
    });

    if (payment.status === 'SUCCESS') {
      return {
        success: true,
        status: 'success',
        message: 'Payment already verified and credited',
        txnRef: payment.txnRef,
        amountMinor: Number(payment.amountMinor),
        amountMajor: Number(payment.amountMajor),
        currency: payment.currency,
        wasAlreadyProcessed: true,
        providerResponseCode: payment.providerResponseCode || null,
        providerResponseMessage: payment.providerResponseMessage || null,
        paymentReference: payment.paymentReference || null,
        retrievalReferenceNumber: payment.retrievalReferenceNumber || null,
      };
    }
    if (payment.status === 'CANCELLED') {
      return {
        success: false,
        status: 'cancelled',
        message: 'Payment was cancelled',
        txnRef: payment.txnRef,
        amountMinor: Number(payment.amountMinor),
        amountMajor: Number(payment.amountMajor),
        currency: payment.currency,
        wasAlreadyProcessed: true,
        providerResponseCode: payment.providerResponseCode || null,
        providerResponseMessage: payment.providerResponseMessage || null,
        paymentReference: payment.paymentReference || null,
        retrievalReferenceNumber: payment.retrievalReferenceNumber || null,
      };
    }

    const expectedAmountMinor = input.expectedAmountMinor ?? Number(payment.amountMinor);
    if (expectedAmountMinor !== Number(payment.amountMinor)) {
      throw new PaymentException('Amount mismatch for verification request', 400, 'AMOUNT_MISMATCH');
    }

    if (input.checkoutResponse !== undefined) {
      await prisma.interswitchPayment.update({
        where: { id: payment.id },
        data: {
          rawCheckoutCallback: toJsonValue(input.checkoutResponse),
        },
      });
    }

    if (isCheckoutCancelledSignal(input.checkoutResponse)) {
      await prisma.$transaction(async (tx) => {
        await tx.interswitchPayment.update({
          where: { id: payment.id },
          data: {
            status: 'CANCELLED',
            providerResponseMessage: 'Checkout cancelled by user',
            providerResponseDescription: 'Checkout cancelled by user',
            rawCheckoutCallback: toJsonValue(input.checkoutResponse),
          },
        });
        await tx.transaction.updateMany({
          where: {
            reference: payment.txnRef,
            userId: payment.userId,
            status: 'PENDING',
          },
          data: {
            status: 'FAILED',
          },
        });
      });
      return {
        success: false,
        status: 'cancelled',
        message: 'Payment was cancelled',
        txnRef: payment.txnRef,
        amountMinor: Number(payment.amountMinor),
        amountMajor: Number(payment.amountMajor),
        currency: payment.currency,
        wasAlreadyProcessed: false,
        providerResponseCode: null,
        providerResponseMessage: 'Checkout cancelled by user',
        paymentReference: payment.paymentReference || null,
        retrievalReferenceNumber: payment.retrievalReferenceNumber || null,
      };
    }

    let verifyRaw: RequeryResponse;
    try {
      const requeryUrl = buildRequeryUrl(payment.txnRef, expectedAmountMinor);
      console.info('[Interswitch][Verify] sending confirmation request', {
        txnRef: payment.txnRef,
        expectedAmountMinor,
        currentDbStatus: payment.status,
        requeryUrl,
      });
      verifyRaw = await requeryPayment(payment.txnRef, expectedAmountMinor);
      console.info('[Interswitch][Verify] confirmation response received', {
        txnRef: payment.txnRef,
        rawResponseBody: verifyRaw,
      });
    } catch (error) {
      await prisma.interswitchPayment.update({
        where: { id: payment.id },
        data: {
          status: 'UNVERIFIED',
          providerResponseMessage: error instanceof Error ? error.message : 'Requery failed',
          providerResponseDescription: error instanceof Error ? error.message : 'Requery failed',
          rawVerifyResponse: {
            checkoutResponse: input.checkoutResponse ?? null,
            requeryError: error instanceof Error ? error.message : String(error),
          },
        },
      });

      return {
        success: false,
        status: 'unverified',
        message: 'Payment could not be confirmed yet',
        txnRef: payment.txnRef,
        amountMinor: Number(payment.amountMinor),
        amountMajor: Number(payment.amountMajor),
        currency: payment.currency,
        wasAlreadyProcessed: false,
        providerResponseCode: null,
        providerResponseMessage: error instanceof Error ? error.message : 'Requery failed',
        paymentReference: payment.paymentReference || null,
        retrievalReferenceNumber: payment.retrievalReferenceNumber || null,
      };
    }

    const normalized = normalizeRequeryPayload(verifyRaw);
    const isVerifiedSuccess =
      normalized.responseCode === '00' &&
      normalized.amount === Number(payment.amountMinor) &&
      normalized.merchantReference === payment.txnRef;

    if (!isVerifiedSuccess) {
      // Interswitch code 09 indicates the transaction is accepted but awaiting final provider confirmation.
      const failureStatus: InterswitchFundingStatus =
        normalized.responseCode === INTERSWITCH_PENDING_RESPONSE_CODE
          ? 'PENDING'
          : normalized.responseCode
            ? 'FAILED'
            : 'UNVERIFIED';
      const failureMessage =
        failureStatus === 'PENDING'
          ? normalized.responseDescription || 'Payment is pending confirmation'
          : normalized.responseDescription || 'Payment verification failed';

      await prisma.$transaction(async (tx) => {
        await tx.interswitchPayment.update({
          where: { id: payment.id },
          data: {
            status: failureStatus,
            providerResponseCode: normalized.responseCode || null,
            providerResponseMessage: failureMessage,
            providerResponseDescription: failureMessage,
            merchantReference: normalized.merchantReference || null,
            paymentReference: normalized.paymentReference || null,
            retrievalReferenceNumber: normalized.retrievalReferenceNumber || null,
            rawVerifyResponse: {
              checkoutResponse: input.checkoutResponse ?? null,
              requeryResponse: toJsonValue(verifyRaw),
            } as Prisma.InputJsonValue,
          },
        });

        if (failureStatus !== 'PENDING') {
          await tx.transaction.updateMany({
            where: {
              reference: payment.txnRef,
              userId: payment.userId,
              status: 'PENDING',
            },
            data: {
              status: 'FAILED',
              metadata: mergeMetadata(payment.rawInitPayload, {
                providerResponseCode: normalized.responseCode,
                providerResponseDescription: failureMessage,
                merchantReference: normalized.merchantReference,
                paymentReference: normalized.paymentReference,
                retrievalReferenceNumber: normalized.retrievalReferenceNumber,
              }),
            },
          });
        }
      });

      const mappedFailureStatus = mapStatus(failureStatus);
      console.info('[Interswitch][Verify] final approval decision', {
        txnRef: payment.txnRef,
        success: false,
        status: mappedFailureStatus,
        providerResponseCode: normalized.responseCode || null,
        providerResponseMessage: failureMessage,
      });
      return {
        success: false,
        status: mappedFailureStatus,
        message: failureMessage,
        txnRef: payment.txnRef,
        amountMinor: Number(payment.amountMinor),
        amountMajor: Number(payment.amountMajor),
        currency: payment.currency,
        wasAlreadyProcessed: false,
        providerResponseCode: normalized.responseCode || null,
        providerResponseMessage: failureMessage,
        paymentReference: normalized.paymentReference || null,
        retrievalReferenceNumber: normalized.retrievalReferenceNumber || null,
      };
    }

    const transitionResult = await prisma.$transaction(async (tx) => {
      const paymentUpdate = await tx.interswitchPayment.updateMany({
        where: {
          id: payment.id,
          status: {
            in: ['PENDING', 'UNVERIFIED'],
          },
        },
        data: {
          status: 'SUCCESS',
          providerResponseCode: normalized.responseCode,
          providerResponseMessage: normalized.responseDescription || 'Approved',
          providerResponseDescription: normalized.responseDescription || 'Approved',
          merchantReference: normalized.merchantReference,
          paymentReference: normalized.paymentReference || null,
          retrievalReferenceNumber: normalized.retrievalReferenceNumber || null,
          rawVerifyResponse: {
            checkoutResponse: input.checkoutResponse ?? null,
            requeryResponse: toJsonValue(verifyRaw),
          } as Prisma.InputJsonValue,
          processedAt: new Date(),
        },
      });

      if (paymentUpdate.count === 0) {
        const latest = await tx.interswitchPayment.findUnique({ where: { id: payment.id } });
        return {
          didCredit: false,
          latestStatus: latest?.status,
        };
      }

      await tx.wallet.upsert({
        where: {
          userId_currency: {
            userId: payment.userId,
            currency: 'NGN',
          },
        },
        create: {
          userId: payment.userId,
          currency: 'NGN',
          balance: payment.amountMajor,
        },
        update: {
          balance: {
            increment: Number(payment.amountMajor),
          },
        },
      });

      await tx.transaction.updateMany({
        where: {
          reference: payment.txnRef,
          userId: payment.userId,
          status: 'PENDING',
        },
        data: {
          status: 'COMPLETED',
          metadata: mergeMetadata(payment.rawInitPayload, {
            providerResponseCode: normalized.responseCode,
            providerResponseDescription: normalized.responseDescription,
            merchantReference: normalized.merchantReference,
            paymentReference: normalized.paymentReference,
            retrievalReferenceNumber: normalized.retrievalReferenceNumber,
            processedAt: new Date().toISOString(),
          }),
        },
      });

      return {
        didCredit: true,
        latestStatus: 'SUCCESS' as InterswitchFundingStatus,
      };
    });

    const wasAlreadyProcessed = !transitionResult.didCredit;
    const status = mapStatus((transitionResult.latestStatus as InterswitchFundingStatus) || 'SUCCESS');
    const message = status === 'success' ? 'Payment verified and wallet credited' : 'Payment already processed';
    console.info('[Interswitch][Verify] final approval decision', {
      txnRef: payment.txnRef,
      success: status === 'success',
      status,
      providerResponseCode: normalized.responseCode || null,
      providerResponseMessage: normalized.responseDescription || 'Approved',
      wasAlreadyProcessed,
    });

    return {
      success: status === 'success',
      status,
      message,
      txnRef: payment.txnRef,
      amountMinor: Number(payment.amountMinor),
      amountMajor: Number(payment.amountMajor),
      currency: payment.currency,
      wasAlreadyProcessed,
      providerResponseCode: normalized.responseCode || null,
      providerResponseMessage: normalized.responseDescription || 'Approved',
      paymentReference: normalized.paymentReference || null,
      retrievalReferenceNumber: normalized.retrievalReferenceNumber || null,
    };
  }
}

export const paymentService = new PaymentService();

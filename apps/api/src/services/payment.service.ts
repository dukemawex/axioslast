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
  mode: 'TEST' | 'LIVE';
  redirectUrl: string;
}

export interface VerifyPaymentResult {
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

const VERIFY_PATH = '/collections/api/v1/gettransaction.json';

const INTEGRATION_MODE = env.INTERSWITCH_MODE;

const VERIFY_BASE_URL =
  INTEGRATION_MODE === 'LIVE'
    ? 'https://webpay.interswitchng.com'
    : 'https://qa.interswitchng.com';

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

function mapStatus(status: InterswitchFundingStatus): 'success' | 'failed' | 'unverified' | 'pending' {
  if (status === 'SUCCESS') return 'success';
  if (status === 'FAILED') return 'failed';
  if (status === 'UNVERIFIED') return 'unverified';
  return 'pending';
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

    const amountMajorDecimal = new Decimal(input.amountMajor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    await prisma.$transaction(async (tx) => {
      await tx.interswitchPayment.create({
        data: {
          userId: input.userId,
          email: input.email,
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
      mode: INTEGRATION_MODE,
      redirectUrl,
    };
  }

  async verifyInterswitchPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    const payment = await prisma.interswitchPayment.findUnique({
      where: { txnRef: input.txnRef },
    });

    if (!payment || payment.userId !== input.userId) {
      throw new PaymentException('Transaction not found', 404, 'TRANSACTION_NOT_FOUND');
    }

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
        providerResponseCode: payment.providerResponseCode || undefined,
        providerResponseDescription: payment.providerResponseDescription || undefined,
        paymentReference: payment.paymentReference || undefined,
        retrievalReferenceNumber: payment.retrievalReferenceNumber || undefined,
      };
    }

    const expectedAmountMinor = input.expectedAmountMinor ?? Number(payment.amountMinor);
    if (expectedAmountMinor !== Number(payment.amountMinor)) {
      throw new PaymentException('Amount mismatch for verification request', 400, 'AMOUNT_MISMATCH');
    }

    let verifyRaw: RequeryResponse;
    try {
      verifyRaw = await requeryPayment(payment.txnRef, expectedAmountMinor);
    } catch (error) {
      await prisma.interswitchPayment.update({
        where: { id: payment.id },
        data: {
          status: 'UNVERIFIED',
          providerResponseDescription: error instanceof Error ? error.message : 'Requery failed',
          rawVerifyPayload: {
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
      };
    }

    const normalized = normalizeRequeryPayload(verifyRaw);
    const isVerifiedSuccess =
      normalized.responseCode === '00' &&
      normalized.amount === Number(payment.amountMinor) &&
      normalized.merchantReference === payment.txnRef;

    if (!isVerifiedSuccess) {
      const failureStatus: InterswitchFundingStatus = normalized.responseCode ? 'FAILED' : 'UNVERIFIED';

      await prisma.$transaction(async (tx) => {
        await tx.interswitchPayment.update({
          where: { id: payment.id },
          data: {
            status: failureStatus,
            providerResponseCode: normalized.responseCode || null,
            providerResponseDescription: normalized.responseDescription || 'Payment verification failed',
            merchantReference: normalized.merchantReference || null,
            paymentReference: normalized.paymentReference || null,
            retrievalReferenceNumber: normalized.retrievalReferenceNumber || null,
          rawVerifyPayload: {
            checkoutResponse: input.checkoutResponse ?? null,
            requeryResponse: toJsonValue(verifyRaw),
          } as Prisma.InputJsonValue,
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
            metadata: mergeMetadata(payment.rawInitPayload, {
              providerResponseCode: normalized.responseCode,
              providerResponseDescription: normalized.responseDescription,
              merchantReference: normalized.merchantReference,
              paymentReference: normalized.paymentReference,
              retrievalReferenceNumber: normalized.retrievalReferenceNumber,
            }),
          },
        });
      });

      return {
        success: false,
        status: mapStatus(failureStatus),
        message: normalized.responseDescription || 'Payment verification failed',
        txnRef: payment.txnRef,
        amountMinor: Number(payment.amountMinor),
        amountMajor: Number(payment.amountMajor),
        currency: payment.currency,
        wasAlreadyProcessed: false,
        providerResponseCode: normalized.responseCode || undefined,
        providerResponseDescription: normalized.responseDescription || undefined,
        paymentReference: normalized.paymentReference || undefined,
        retrievalReferenceNumber: normalized.retrievalReferenceNumber || undefined,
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
          providerResponseDescription: normalized.responseDescription || 'Approved',
          merchantReference: normalized.merchantReference,
          paymentReference: normalized.paymentReference || null,
          retrievalReferenceNumber: normalized.retrievalReferenceNumber || null,
          rawVerifyPayload: {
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

    return {
      success: status === 'success',
      status,
      message: status === 'success' ? 'Payment verified and wallet credited' : 'Payment already processed',
      txnRef: payment.txnRef,
      amountMinor: Number(payment.amountMinor),
      amountMajor: Number(payment.amountMajor),
      currency: payment.currency,
      wasAlreadyProcessed,
      providerResponseCode: normalized.responseCode || undefined,
      providerResponseDescription: normalized.responseDescription || undefined,
      paymentReference: normalized.paymentReference || undefined,
      retrievalReferenceNumber: normalized.retrievalReferenceNumber || undefined,
    };
  }
}

export const paymentService = new PaymentService();

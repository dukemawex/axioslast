import crypto from 'crypto';
import { Response, NextFunction } from 'express';
import { z } from 'zod';
import Decimal from 'decimal.js';
import { AuthRequest } from '../middleware/auth.middleware';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { getRate } from '../services/rates.service';
import { verifyPin } from '../services/pin.service';
import * as flutterwave from '../services/flutterwave.service';

const initiateTransferSchema = z.object({
  amount: z.number().positive(),
  sourceCurrency: z.enum(['NGN', 'UGX', 'KES', 'GHS', 'ZAR']),
  destinationCurrency: z.enum(['NGN', 'UGX', 'KES', 'GHS', 'ZAR']),
  accountNumber: z.string().trim().regex(/^\d{6,18}$/),
  bankCode: z.string().trim().min(1),
  bankName: z.string().trim().min(1).max(120).optional(),
  country: z.string().trim().regex(/^[a-zA-Z]{2}$/).transform((value) => value.toUpperCase()),
  narration: z.string().trim().min(1).max(200).optional(),
});

const resolveTransferAccountSchema = z.object({
  accountNumber: z.string().trim().regex(/^\d{6,18}$/),
  bankCode: z.string().trim().min(1),
  country: z.string().trim().regex(/^[a-zA-Z]{2}$/).transform((value) => value.toUpperCase()),
});

const confirmTransferSchema = z.object({
  previewId: z.string().trim().min(1),
  transactionPin: z.string().trim().regex(/^\d{4}$/),
});

interface TransferPreview {
  previewId: string;
  userId: string;
  amount: string;
  sourceCurrency: string;
  destinationCurrency: string;
  accountNumber: string;
  bankCode: string;
  bankName?: string;
  country: string;
  narration: string;
  recipientName: string;
  exchangeRate: string;
  theyReceive: string;
  fee: string;
  reference: string;
  createdAt: string;
}

const PREVIEW_TTL_SECONDS = 60;
const TRANSFER_FEE_RATE = new Decimal('0.015');

function buildPreviewKey(userId: string, previewId: string): string {
  return `transfer:preview:${userId}:${previewId}`;
}

export async function getBanks(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const country = typeof req.query.country === 'string' ? req.query.country.trim().toUpperCase() : '';
    if (!country) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'country query parameter is required' });
      return;
    }

    const banks = await flutterwave.getBanks(country);
    res.json(banks);
  } catch (err) {
    next(err);
  }
}

export async function initiateTransfer(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as Record<string, unknown>;
    const resolveOnly =
      body &&
      body.amount === undefined &&
      body.sourceCurrency === undefined &&
      body.destinationCurrency === undefined;

    if (resolveOnly) {
      const resolveData = resolveTransferAccountSchema.parse(req.body);
      const recipient = await flutterwave.resolveAccount(
        resolveData.accountNumber,
        resolveData.bankCode,
        resolveData.country
      );

      res.json({ recipientName: recipient.accountName });
      return;
    }

    const userId = req.userId!;
    const data = initiateTransferSchema.parse(req.body);
    const amount = new Decimal(data.amount);

    const wallet = await prisma.wallet.findUnique({
      where: {
        userId_currency: {
          userId,
          currency: data.sourceCurrency,
        },
      },
    });

    if (!wallet || new Decimal(wallet.balance.toString()).lt(amount)) {
      throw new Error('INSUFFICIENT_BALANCE');
    }

    const rate =
      data.sourceCurrency === data.destinationCurrency
        ? new Decimal(1)
        : await getRate(data.sourceCurrency, data.destinationCurrency);

    const recipient = await flutterwave.resolveAccount(data.accountNumber, data.bankCode, data.country);

    const fee = amount.mul(TRANSFER_FEE_RATE).toDecimalPlaces(2, Decimal.ROUND_UP);
    const theyReceive = amount
      .minus(fee)
      .mul(rate)
      .toDecimalPlaces(2, Decimal.ROUND_DOWN);

    const previewId = crypto.randomUUID();
    const reference = `AXP-FLW-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    const preview: TransferPreview = {
      previewId,
      userId,
      amount: amount.toString(),
      sourceCurrency: data.sourceCurrency,
      destinationCurrency: data.destinationCurrency,
      accountNumber: data.accountNumber,
      bankCode: data.bankCode,
      bankName: data.bankName,
      country: data.country,
      narration: data.narration || 'Wallet withdrawal',
      recipientName: recipient.accountName,
      exchangeRate: rate.toString(),
      theyReceive: theyReceive.toString(),
      fee: fee.toString(),
      reference,
      createdAt: new Date().toISOString(),
    };

    await redis.set(
      buildPreviewKey(userId, previewId),
      JSON.stringify(preview),
      'EX',
      PREVIEW_TTL_SECONDS
    );

    res.json({
      previewId,
      recipientName: preview.recipientName,
      exchangeRate: preview.exchangeRate,
      youSend: preview.amount,
      theyReceive: preview.theyReceive,
      fee: preview.fee,
      expiresIn: PREVIEW_TTL_SECONDS,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: err.errors });
      return;
    }
    next(err);
  }
}

export async function confirmTransfer(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.userId!;
    const data = confirmTransferSchema.parse(req.body);

    await verifyPin(userId, data.transactionPin);

    const previewRaw = await redis.get(buildPreviewKey(userId, data.previewId));
    if (!previewRaw) {
      res.status(400).json({
        error: 'PREVIEW_EXPIRED',
        message: 'Transfer preview expired, please initiate again',
      });
      return;
    }

    const preview = JSON.parse(previewRaw) as TransferPreview;

    const debitAmount = new Decimal(preview.amount);

    const wallet = await prisma.wallet.findUnique({
      where: {
        userId_currency: {
          userId,
          currency: preview.sourceCurrency,
        },
      },
    });

    if (!wallet || new Decimal(wallet.balance.toString()).lt(debitAmount)) {
      throw new Error('INSUFFICIENT_BALANCE');
    }

    const transaction = await prisma.$transaction(async (tx) => {
      await tx.wallet.update({
        where: {
          userId_currency: {
            userId,
            currency: preview.sourceCurrency,
          },
        },
        data: {
          balance: { decrement: debitAmount.toNumber() },
        },
      });

      return tx.transaction.create({
        data: {
          userId,
          type: 'WITHDRAWAL',
          status: 'PENDING',
          fromCurrency: preview.sourceCurrency,
          toCurrency: preview.destinationCurrency,
          fromAmount: debitAmount,
          toAmount: new Decimal(preview.theyReceive),
          exchangeRate: new Decimal(preview.exchangeRate),
          fee: new Decimal(preview.fee),
          reference: preview.reference,
          narration: preview.narration,
          provider: 'FLUTTERWAVE',
          resolvedAcctName: preview.recipientName,
          feeCharged: new Decimal(preview.fee),
          metadata: {
            bankCode: preview.bankCode,
            bankName: preview.bankName,
            accountNumber: preview.accountNumber,
            country: preview.country,
            previewId: preview.previewId,
          },
        },
      });
    });

    try {
      const transfer = await flutterwave.initiateTransfer({
        accountBank: preview.bankCode,
        accountNumber: preview.accountNumber,
        amount: Number(preview.theyReceive),
        currency: preview.destinationCurrency,
        narration: preview.narration,
        reference: preview.reference,
        debitCurrency: preview.sourceCurrency,
      });

      await prisma.transaction.update({
        where: { id: transaction.id },
        data: {
          providerReference: transfer.transferId,
          providerStatus: transfer.status,
          flutterwaveId: transfer.transferId,
        },
      });

      await redis.del(buildPreviewKey(userId, data.previewId));

      res.json({
        transferId: transfer.transferId,
        status: 'PENDING',
        message: 'Transfer initiated successfully',
      });
      return;
    } catch (providerError) {
      await prisma.$transaction(async (tx) => {
        await tx.wallet.update({
          where: {
            userId_currency: {
              userId,
              currency: preview.sourceCurrency,
            },
          },
          data: {
            balance: { increment: debitAmount.toNumber() },
          },
        });

        await tx.transaction.update({
          where: { id: transaction.id },
          data: {
            status: 'FAILED',
            providerStatus: 'FAILED',
          },
        });

        await tx.failedTransfer.create({
          data: {
            transactionId: transaction.id,
            userId,
            reference: preview.reference,
            provider: 'FLUTTERWAVE',
            reason: providerError instanceof Error ? providerError.message : 'Unknown provider error',
            metadata: {
              previewId: preview.previewId,
              bankCode: preview.bankCode,
              bankName: preview.bankName,
              accountNumber: preview.accountNumber,
            },
          },
        });
      });

      await redis.del(buildPreviewKey(userId, data.previewId));

      res.status(502).json({
        error: 'TRANSFER_INITIATION_FAILED',
        message: 'Unable to complete transfer right now. Your wallet debit has been reversed.',
      });
      return;
    }
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'VALIDATION_ERROR', details: err.errors });
      return;
    }
    next(err);
  }
}


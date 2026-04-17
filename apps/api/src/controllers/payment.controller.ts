import { Response } from 'express';
import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { AuthRequest } from '../middleware/auth.middleware';
import { paymentService, PaymentException } from '../services/payment.service';

const initiateSchema = z.object({
  amount: z.number().positive(),
  email: z.string().email(),
  customerId: z.string().min(1),
  description: z.string().min(1).max(120).optional(),
});

const mergeMetadata = (
  metadata: unknown,
  update: Record<string, unknown>
): Prisma.InputJsonValue => {
  const base = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? (metadata as Record<string, unknown>)
    : {};
  return { ...base, ...update } as Prisma.InputJsonValue;
};

export async function initiatePayment(req: AuthRequest, res: Response): Promise<void> {
  try {
    const data = initiateSchema.parse(req.body);

    if (!req.userId || data.customerId !== req.userId) {
      res.status(403).json({
        success: false,
        message: 'customerId must match the authenticated user',
      });
      return;
    }

    const callbackUrl = `${env.CLIENT_URL}/payment/callback`;
    const result = await paymentService.initiatePayment({
      amount: data.amount,
      email: data.email,
      customerId: data.customerId,
      description: data.description || 'Wallet Deposit',
      callbackUrl,
    });

    await prisma.transaction.create({
      data: {
        userId: req.userId,
        type: 'DEPOSIT',
        status: 'PENDING',
        fromCurrency: 'NGN',
        toCurrency: 'NGN',
        fromAmount: new Decimal(data.amount),
        toAmount: new Decimal(data.amount),
        exchangeRate: new Decimal(1),
        fee: new Decimal(0),
        reference: result.transactionRef,
        narration: data.description || 'Wallet Deposit',
        metadata: {
          provider: 'interswitch',
          checkoutAmountInKobo: result.amountInKobo,
          email: data.email,
          customerId: data.customerId,
        },
      },
    });

    res.status(200).json({
      success: true,
      data: {
        transactionRef: result.transactionRef,
        paymentUrl: result.paymentUrl,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown payment initiation error';

    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Invalid payload', details: error.flatten() });
      return;
    }

    if (error instanceof PaymentException) {
      console.error('[PaymentController] initiatePayment error:', {
        message,
        statusCode: error.statusCode,
        raw: error.raw,
      });

      res.status(error.statusCode).json({
        success: false,
        error: 'PAYMENT_INITIATION_FAILED',
        message: error.message,
        ...(env.NODE_ENV !== 'production' ? { debug: error.raw } : {}),
      });
      return;
    }

    console.error('[PaymentController] initiatePayment error:', {
      message,
      raw: error,
    });

    res.status(500).json({
      success: false,
      error: 'PAYMENT_INITIATION_FAILED',
      message,
    });
  }
}

export async function verifyPayment(req: AuthRequest, res: Response): Promise<void> {
  try {
    const transactionRef = req.params.transactionRef;

    if (!transactionRef) {
      res.status(400).json({ success: false, message: 'transactionRef is required' });
      return;
    }

    const transaction = await prisma.transaction.findUnique({
      where: { reference: transactionRef },
    });

    if (!transaction || transaction.userId !== req.userId) {
      res.status(404).json({ success: false, message: 'Transaction not found' });
      return;
    }

    if (transaction.status === 'COMPLETED') {
      res.status(200).json({
        success: true,
        message: 'Transaction already verified',
        data: transaction,
      });
      return;
    }

    const metadata =
      transaction.metadata && typeof transaction.metadata === 'object' && !Array.isArray(transaction.metadata)
        ? (transaction.metadata as Record<string, unknown>)
        : null;

    const amountInKobo =
      typeof metadata?.checkoutAmountInKobo === 'number' && Number.isFinite(metadata.checkoutAmountInKobo)
        ? Math.round(metadata.checkoutAmountInKobo)
        : new Decimal(transaction.fromAmount.toString())
            .mul(100)
            .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
            .toNumber();

    const result = await paymentService.verifyPayment(transactionRef, amountInKobo);

    const updated = await prisma.transaction.update({
      where: { reference: transactionRef },
      data: {
        status: result.success ? 'COMPLETED' : 'FAILED',
        metadata: mergeMetadata(transaction.metadata, {
          responseCode: result.responseCode,
          responseDescription: result.description,
          verifiedAt: new Date().toISOString(),
          verifyRaw: result.raw,
        }),
      },
    });

    res.status(200).json({
      success: result.success,
      message: result.description,
      data: updated,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown payment verification error';

    if (error instanceof PaymentException) {
      console.error('[PaymentController] verifyPayment error:', {
        message,
        statusCode: error.statusCode,
        raw: error.raw,
      });

      res.status(error.statusCode).json({
        success: false,
        error: 'PAYMENT_VERIFICATION_FAILED',
        message: error.message,
        ...(env.NODE_ENV !== 'production' ? { debug: error.raw } : {}),
      });
      return;
    }

    console.error('[PaymentController] verifyPayment error:', {
      message,
      raw: error,
    });

    res.status(500).json({
      success: false,
      error: 'PAYMENT_VERIFICATION_FAILED',
      message,
    });
  }
}

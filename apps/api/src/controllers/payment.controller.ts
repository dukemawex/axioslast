import { Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { AuthRequest } from '../middleware/auth.middleware';
import { paymentService, PaymentException } from '../services/payment.service';

const initSchema = z.object({
  email: z.string().email(),
  fullName: z.string().trim().min(2).max(120).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  amount: z.number().positive(),
  userId: z.string().min(1).optional(),
});

const verifySchema = z.object({
  txnRef: z.string().trim().min(1),
  expectedAmountMinor: z.number().int().positive().optional(),
  checkoutResponse: z.unknown().optional(),
});

export async function initiateInterswitchPayment(req: AuthRequest, res: Response): Promise<void> {
  try {
    if (!req.userId) {
      res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required' });
      return;
    }

    const payload = initSchema.parse(req.body);

    if (payload.userId && payload.userId !== req.userId) {
      res.status(403).json({
        success: false,
        error: 'FORBIDDEN',
        message: 'userId must match authenticated user',
      });
      return;
    }

    const result = await paymentService.initializeInterswitchPayment({
      userId: req.userId,
      email: payload.email,
      fullName: payload.fullName || payload.name || payload.email,
      amountMajor: payload.amount,
      currency: '566',
    });

    res.status(200).json({
      success: true,
      data: {
        merchantCode: result.merchantCode,
        payItemId: result.payItemId,
        payItemName: result.payItemName,
        txnRef: result.txnRef,
        amountMinor: result.amountMinor,
        currency: result.currency,
        mode: result.mode,
        redirectUrl: result.redirectUrl,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: error.flatten(),
      });
      return;
    }

    if (error instanceof PaymentException) {
      res.status(error.statusCode).json({
        success: false,
        error: error.code,
        message: error.message,
        ...(env.NODE_ENV !== 'production' ? { debug: error.raw } : {}),
      });
      return;
    }

    res.status(500).json({
      success: false,
      error: 'PAYMENT_INIT_ERROR',
      message: error instanceof Error ? error.message : 'Payment initialization failed',
    });
  }
}

export async function verifyInterswitchPayment(req: AuthRequest, res: Response): Promise<void> {
  try {
    if (!req.userId) {
      res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required' });
      return;
    }

    const payload = verifySchema.parse(req.body);

    const result = await paymentService.verifyInterswitchPayment({
      userId: req.userId,
      txnRef: payload.txnRef,
      expectedAmountMinor: payload.expectedAmountMinor,
      checkoutResponse: payload.checkoutResponse,
    });

    res.status(200).json({
      success: result.success,
      data: result,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        success: false,
        error: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: error.flatten(),
      });
      return;
    }

    if (error instanceof PaymentException) {
      res.status(error.statusCode).json({
        success: false,
        error: error.code,
        message: error.message,
        ...(env.NODE_ENV !== 'production' ? { debug: error.raw } : {}),
      });
      return;
    }

    res.status(500).json({
      success: false,
      error: 'PAYMENT_VERIFY_ERROR',
      message: error instanceof Error ? error.message : 'Payment verification failed',
    });
  }
}

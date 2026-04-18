import { Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { requireAuth, type AuthRequest } from '../middleware/auth.middleware';
import { paymentService, PaymentException } from '../services/payment.service';
import { getAllBalances } from '../services/walletService';

const router = Router();
const fundingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: { success: false, error: 'RATE_LIMIT', message: 'Too many funding requests. Try again shortly.' },
});

const initiateSchema = z.object({
  amount: z.number().positive(),
  email: z.string().email().optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  currency: z.string().trim().min(3).max(3).optional(),
});

const verifySchema = z.object({
  txnRef: z.string().trim().min(1).optional(),
  reference: z.string().trim().min(1).optional(),
  expectedAmountMinor: z.number().int().positive().optional(),
  checkoutResponse: z.unknown().optional(),
}).refine((value) => Boolean(value.txnRef || value.reference), {
  message: 'txnRef or reference is required',
  path: [],
});

router.use(fundingLimiter);
router.use(requireAuth);

router.post('/initiate', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const payload = initiateSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { email: true, firstName: true, lastName: true },
    });

    if (!user || !req.userId) {
      res.status(404).json({ success: false, error: 'USER_NOT_FOUND', message: 'User not found' });
      return;
    }

    const fullName =
      payload.fullName ||
      payload.name ||
      `${user.firstName || ''} ${user.lastName || ''}`.trim() ||
      user.email;

    const result = await paymentService.initializeInterswitchPayment({
      userId: req.userId,
      email: payload.email || user.email,
      fullName,
      amountMajor: payload.amount,
      currency: payload.currency || '566',
    });

    res.status(200).json({
      success: true,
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
      });
      return;
    }

    res.status(500).json({
      success: false,
      error: 'PAYMENT_INIT_ERROR',
      message: error instanceof Error ? error.message : 'Failed to initialize funding',
    });
  }
});

router.post('/verify', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const payload = verifySchema.parse(req.body);
    const txnRef = payload.txnRef || payload.reference;

    const result = await paymentService.verifyInterswitchPayment({
      userId: req.userId!,
      txnRef: txnRef!,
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
      });
      return;
    }

    res.status(500).json({
      success: false,
      error: 'PAYMENT_VERIFY_ERROR',
      message: error instanceof Error ? error.message : 'Verification failed',
    });
  }
});

router.get('/balance/:userId', async (req: AuthRequest, res: Response): Promise<void> => {
  if (!req.userId || req.params.userId !== req.userId) {
    res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Not allowed' });
    return;
  }

  try {
    const balances = await getAllBalances(req.params.userId);
    res.status(200).json({ balances });
  } catch {
    res.status(500).json({ success: false, error: 'BALANCE_FETCH_ERROR', message: 'Could not fetch balance' });
  }
});

export default router;

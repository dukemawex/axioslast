import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.middleware';
import * as paymentController from '../controllers/payment.controller';

const router = Router();

const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: { success: false, message: 'Too many payment requests. Try again shortly.' },
});

router.use(paymentLimiter);
router.use(requireAuth);
router.post('/interswitch/init', paymentController.initiateInterswitchPayment);
router.post('/interswitch/verify', paymentController.verifyInterswitchPayment);

export default router;

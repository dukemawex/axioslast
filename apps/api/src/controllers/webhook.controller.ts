import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { verifyWebhookSignature } from '../services/interswitch.service';
import { completeDeposit } from '../services/wallet.service';
import { prisma } from '../config/prisma';
import { creditWallet } from '../services/walletService';
import { env } from '../config/env';
import * as flutterwave from '../services/flutterwave.service';

export async function interswitchWebhook(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const signature = req.headers['x-interswitch-signature'] as string || '';
    const rawBody: Buffer = (req as Request & { rawBody?: Buffer }).rawBody || Buffer.from(JSON.stringify(req.body));
    const payload =
      typeof req.body === 'object' && !Buffer.isBuffer(req.body)
        ? (req.body as Record<string, unknown>)
        : (JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>);

    const isValid = verifyWebhookSignature(rawBody, signature);
    if (!isValid) {
      console.error('Invalid Interswitch webhook signature');
      res.status(200).json({ message: 'OK' });
      return;
    }

    const { responseCode, transactionReference, paymentStatus, status } = payload as {
      responseCode?: string;
      transactionReference?: string;
      paymentStatus?: string;
      status?: string;
    };
    const normalizedStatus = (paymentStatus || status || '').toUpperCase();

    const isSuccess = responseCode === '00' || normalizedStatus === 'PAID';

    if (isSuccess && transactionReference) {
      await completeDeposit(transactionReference);

      const transaction = await prisma.transaction.findUnique({
        where: { reference: transactionReference },
      });

      if (transaction && transaction.status === 'PENDING') {
        await prisma.transaction.update({
          where: { reference: transactionReference },
          data: { status: 'COMPLETED' },
        });
        await creditWallet(
          transaction.userId,
          transaction.toCurrency as 'NGN' | 'KES' | 'UGX' | 'GHS' | 'ZAR',
          Number(transaction.toAmount)
        );
        console.log(
          `[Webhook] Wallet credited: ${transaction.userId} +${Number(transaction.toAmount)} ${transaction.toCurrency}`
        );
      }
    }

    res.status(200).json({ message: 'OK' });
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(200).json({ message: 'OK' }); // Always return 200
  }
}

type FlutterwaveWebhookPayload = {
  event?: string;
  data?: {
    id?: number | string;
    tx_ref?: string;
    flw_ref?: string;
    reference?: string;
    status?: string;
  };
};

async function processFlutterwaveWebhookAsync(event: FlutterwaveWebhookPayload): Promise<void> {
  const eventType = event.event || '';

  if (eventType === 'charge.completed') {
    const transactionId = event.data?.id;
    if (!transactionId) {
      return;
    }

    const verification = (await flutterwave.verifyPayment(String(transactionId))) as {
      data?: {
        tx_ref?: string;
        amount?: number | string;
        currency?: string;
        status?: string;
      };
    };

    const txRef = verification.data?.tx_ref || event.data?.tx_ref;
    if (!txRef) {
      return;
    }

    const transaction = await prisma.transaction.findUnique({ where: { reference: txRef } });
    if (!transaction) {
      return;
    }

    if (transaction.status === 'COMPLETED') {
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.wallet.upsert({
        where: {
          userId_currency: {
            userId: transaction.userId,
            currency: transaction.toCurrency,
          },
        },
        create: {
          userId: transaction.userId,
          currency: transaction.toCurrency,
          balance: transaction.toAmount,
        },
        update: {
          balance: { increment: Number(transaction.toAmount) },
        },
      });

      await tx.transaction.update({
        where: { id: transaction.id },
        data: {
          status: 'COMPLETED',
          providerStatus: verification.data?.status || event.data?.status || 'COMPLETED',
          flutterwaveId: String(event.data?.id || ''),
        },
      });

      await tx.notification.create({
        data: {
          userId: transaction.userId,
          type: 'DEPOSIT',
          message: `Deposit of ${transaction.toCurrency} ${transaction.toAmount.toString()} completed`,
          metadata: {
            reference: transaction.reference,
            provider: 'FLUTTERWAVE',
          },
        },
      });
    });

    return;
  }

  if (eventType === 'transfer.completed') {
    const providerReference = String(event.data?.id || event.data?.reference || event.data?.flw_ref || '');
    if (!providerReference) {
      return;
    }

    const transaction = await prisma.transaction.findFirst({
      where: {
        OR: [
          { providerReference },
          { flutterwaveId: providerReference },
          { reference: event.data?.reference || '' },
        ],
      },
    });

    if (!transaction) {
      return;
    }

    if (transaction.status === 'SETTLED') {
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.transaction.update({
        where: { id: transaction.id },
        data: {
          status: 'SETTLED',
          providerStatus: event.data?.status || 'COMPLETED',
        },
      });

      await tx.notification.create({
        data: {
          userId: transaction.userId,
          type: 'WITHDRAWAL',
          message: `Transfer ${transaction.reference || transaction.id} has settled`,
          metadata: {
            providerReference,
            provider: 'FLUTTERWAVE',
          },
        },
      });
    });

    return;
  }

  if (eventType === 'transfer.failed') {
    const providerReference = String(event.data?.id || event.data?.reference || event.data?.flw_ref || '');
    if (!providerReference) {
      return;
    }

    const transaction = await prisma.transaction.findFirst({
      where: {
        OR: [
          { providerReference },
          { flutterwaveId: providerReference },
          { reference: event.data?.reference || '' },
        ],
      },
    });

    if (!transaction) {
      return;
    }

    if (transaction.status === 'FAILED') {
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.wallet.update({
        where: {
          userId_currency: {
            userId: transaction.userId,
            currency: transaction.fromCurrency,
          },
        },
        data: {
          balance: { increment: Number(transaction.fromAmount) },
        },
      });

      await tx.transaction.update({
        where: { id: transaction.id },
        data: {
          status: 'FAILED',
          providerStatus: event.data?.status || 'FAILED',
        },
      });

      await tx.notification.create({
        data: {
          userId: transaction.userId,
          type: 'WITHDRAWAL',
          message: `Transfer ${transaction.reference || transaction.id} failed and funds were reversed`,
          metadata: {
            providerReference,
            provider: 'FLUTTERWAVE',
          },
        },
      });
    });
  }
}

export async function flutterwaveWebhook(req: Request, res: Response): Promise<void> {
  const signatureHeader = req.headers['flutterwave-signature'];
  const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));

  if (!signature) {
    res.status(401).send('Unauthorized');
    return;
  }

  const expectedSignature = crypto
    .createHmac('sha256', env.FLUTTERWAVE_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');

  const signatureBuffer = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');
  const expectedBuffer = Buffer.from(expectedSignature.toLowerCase(), 'utf8');

  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    res.status(401).send('Unauthorized');
    return;
  }

  let payload: FlutterwaveWebhookPayload;
  try {
    payload = JSON.parse(rawBody.toString('utf8')) as FlutterwaveWebhookPayload;
  } catch {
    res.status(400).send('Invalid payload');
    return;
  }

  res.status(200).send('OK');

  processFlutterwaveWebhookAsync(payload).catch((error) => {
    console.error('[FlutterwaveWebhook] processing failed', error);
  });
}

import crypto from 'crypto';
import { z } from 'zod';

const generatedAccessSecret = crypto.randomBytes(32).toString('hex');
const generatedRefreshSecret = crypto.randomBytes(32).toString('hex');
const generatedWebhookSecret = crypto.randomBytes(32).toString('hex');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(8080),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32).optional(),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
  REDIS_TLS_REJECT_UNAUTHORIZED: z.coerce.boolean().default(false),
  JWT_ACCESS_SECRET: z.string().min(32).optional(),
  JWT_REFRESH_SECRET: z.string().min(32).optional(),
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY_DAYS: z.coerce.number().default(30),
  BASE_URL: z.string().url().default('https://api-gateway.interswitchng.com'),
  INTERSWITCH_BASE_URL: z.string().url().optional(),
  INTERSWITCH_PAYMENT_URL: z.string().url().default('https://webpay.interswitchng.com'),
  INTERSWITCH_PASSPORT_URL: z.string().url().default('https://example.invalid'),
  INTERSWITCH_TRANSFER_BASE_URL: z.string().url().optional(),
  INTERSWITCH_TRANSFER_INSTITUTIONS_PATH: z.string().default('/api/v1/banks'),
  INTERSWITCH_TRANSFER_NAME_ENQUIRY_PATH: z.string().default('/api/v1/transfers/resolve'),
  INTERSWITCH_TRANSFER_SINGLE_TRANSFER_PATH: z.string().default('/api/v1/transfers'),
  INTERSWITCH_NAME_ENQUIRY_BASE_URL: z
    .string()
    .url()
    .default('https://sandbox.interswitchng.com/api/v2/nameenquiry'),
  INTERSWITCH_FUNDS_TRANSFER_URL: z
    .string()
    .url()
    .default('https://sandbox.interswitchng.com/api/v1/purchases/transfers'),
  INTERSWITCH_TERMINAL_ID: z.string().min(1).default('3PBP0001'),
  INTERSWITCH_TRANSFER_SECRET_KEY: z.string().min(1).default('placeholder-transfer-secret'),
  INTERSWITCH_CLIENT_ID: z.string().min(1).default('placeholder-client-id'),
  INTERSWITCH_CLIENT_SECRET: z.string().min(1).default('placeholder-client-secret'),
  INTERSWITCH_SECRET_KEY: z.string().min(1).optional(),
  INTERSWITCH_MERCHANT_CODE: z.string().min(1).default('placeholder-merchant-code'),
  INTERSWITCH_PAY_ITEM_ID: z.string().min(1).default('placeholder-pay-item-id'),
  INTERSWITCH_PAY_ITEM_NAME: z.string().min(1).default('Wallet Funding'),
  INTERSWITCH_ENTITY_ID: z.string().min(1).optional(),
  INTERSWITCH_MODE: z.enum(['TEST', 'LIVE']).default('TEST'),
  INTERSWITCH_CURRENCY: z.string().default('566'),
  NEXT_PUBLIC_INTERSWITCH_MERCHANT_CODE: z.string().min(1).default('placeholder-merchant-code'),
  NEXT_PUBLIC_INTERSWITCH_PAY_ITEM_ID: z.string().min(1).default('placeholder-pay-item-id'),
  INTERSWITCH_WEBHOOK_SECRET: z.string().min(1).default(generatedWebhookSecret),
  FLUTTERWAVE_CLIENT_ID: z.string().min(1).default('placeholder-flutterwave-client-id'),
  FLUTTERWAVE_CLIENT_SECRET: z.string().min(1).default('placeholder-flutterwave-client-secret'),
  FLUTTERWAVE_WEBHOOK_SECRET: z.string().min(1).default('placeholder-flutterwave-webhook-secret'),
  TWILIO_ACCOUNT_SID: z.string().min(1).default('placeholder-twilio-sid'),
  TWILIO_AUTH_TOKEN: z.string().min(1).default('placeholder-twilio-token'),
  TWILIO_PHONE_NUMBER: z.string().min(1).default('placeholder-twilio-number'),
  EMAIL_FROM: z.string().email().default('info@axiospay.space'),
  APP_BASE_URL: z.string().url().default('http://localhost:8080').transform((value) => new URL(value).origin),
  BACKEND_URL: z
    .string()
    .url()
    .default('http://localhost:8080')
    .transform((value) => new URL(value).origin),
  FRONTEND_URL: z
    .string()
    .url()
    .default('http://localhost:3000')
    .transform((value) => new URL(value).origin),
  CLIENT_URL: z
    .string()
    .url()
    .optional()
    .transform((value) => (value ? new URL(value).origin : undefined)),
  ENCRYPTION_KEY: z.string().min(32).default(crypto.randomBytes(32).toString('hex')),
  CRON_ENABLED: z.coerce.boolean().default(true),
  ADMIN_EMAIL: z.string().email().default('admin@example.com'),
  EXCHANGE_RATE_API_KEY: z.string().optional(),
  RATE_REFRESH_INTERVAL_MS: z.coerce.number().default(600000),
  RATE_SPREAD_PERCENT: z.coerce.number().default(0.3),
  DOJAH_APP_ID: z.string().optional(),
  DOJAH_SECRET_KEY: z.string().optional(),
  SMILE_IDENTITY_PARTNER_ID: z.string().optional(),
  SMILE_IDENTITY_API_KEY: z.string().optional(),
  SMILE_IDENTITY_SID_SERVER: z.string().default('0'),
});

const result = envSchema.safeParse(process.env);
if (!result.success) {
  console.error('❌ Invalid environment variables:');
  const errors = result.error.flatten().fieldErrors;
  Object.entries(errors).forEach(([key, messages]) => {
    console.error(`  ${key}: ${messages?.join(', ')}`);
  });
  process.exit(1);
}

if (
  result.data.NODE_ENV === 'production' &&
  !result.data.JWT_SECRET &&
  !result.data.JWT_ACCESS_SECRET &&
  !result.data.JWT_REFRESH_SECRET
) {
  console.error('❌ JWT_SECRET (or JWT_ACCESS_SECRET/JWT_REFRESH_SECRET) must be set in production.');
  process.exit(1);
}

const defaultedKeys = [
  'REDIS_URL',
  'REDIS_TLS_REJECT_UNAUTHORIZED',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'BASE_URL',
  'INTERSWITCH_BASE_URL',
  'INTERSWITCH_PAYMENT_URL',
  'INTERSWITCH_PASSPORT_URL',
  'INTERSWITCH_TRANSFER_BASE_URL',
  'INTERSWITCH_TRANSFER_INSTITUTIONS_PATH',
  'INTERSWITCH_TRANSFER_NAME_ENQUIRY_PATH',
  'INTERSWITCH_TRANSFER_SINGLE_TRANSFER_PATH',
  'INTERSWITCH_NAME_ENQUIRY_BASE_URL',
  'INTERSWITCH_FUNDS_TRANSFER_URL',
  'INTERSWITCH_TERMINAL_ID',
  'INTERSWITCH_TRANSFER_SECRET_KEY',
  'INTERSWITCH_CLIENT_ID',
  'INTERSWITCH_CLIENT_SECRET',
  'INTERSWITCH_SECRET_KEY',
  'INTERSWITCH_MERCHANT_CODE',
  'INTERSWITCH_PAY_ITEM_ID',
  'INTERSWITCH_PAY_ITEM_NAME',
  'INTERSWITCH_ENTITY_ID',
  'INTERSWITCH_MODE',
  'INTERSWITCH_CURRENCY',
  'NEXT_PUBLIC_INTERSWITCH_MERCHANT_CODE',
  'NEXT_PUBLIC_INTERSWITCH_PAY_ITEM_ID',
  'INTERSWITCH_WEBHOOK_SECRET',
  'FLUTTERWAVE_CLIENT_ID',
  'FLUTTERWAVE_CLIENT_SECRET',
  'FLUTTERWAVE_WEBHOOK_SECRET',
  'EMAIL_FROM',
  'ENCRYPTION_KEY',
  'ADMIN_EMAIL',
  'EXCHANGE_RATE_API_KEY',
  'DOJAH_APP_ID',
  'DOJAH_SECRET_KEY',
  'SMILE_IDENTITY_PARTNER_ID',
  'SMILE_IDENTITY_API_KEY',
  'SMILE_IDENTITY_SID_SERVER',
] as const;

const missingKeys = defaultedKeys.filter((key) => !process.env[key]);
if (missingKeys.length > 0) {
  console.warn(
    `⚠️ Missing optional environment variables. Using safe defaults for: ${missingKeys.join(', ')}`
  );
}

const normalizedEnv = {
  ...result.data,
  JWT_ACCESS_SECRET:
    result.data.JWT_ACCESS_SECRET ?? result.data.JWT_SECRET ?? generatedAccessSecret,
  JWT_REFRESH_SECRET:
    result.data.JWT_REFRESH_SECRET ?? result.data.JWT_SECRET ?? generatedRefreshSecret,
  INTERSWITCH_CLIENT_SECRET: result.data.INTERSWITCH_CLIENT_SECRET || result.data.INTERSWITCH_SECRET_KEY,
  // BASE_URL is kept for requested .env compatibility, while INTERSWITCH_BASE_URL
  // is the canonical key consumed by services in this codebase.
  INTERSWITCH_BASE_URL: result.data.INTERSWITCH_BASE_URL || result.data.BASE_URL,
  INTERSWITCH_TRANSFER_BASE_URL:
    result.data.INTERSWITCH_TRANSFER_BASE_URL || result.data.INTERSWITCH_BASE_URL || result.data.BASE_URL,
  CLIENT_URL: result.data.CLIENT_URL || result.data.FRONTEND_URL || 'https://axioslast-web.vercel.app',
};

export const env = normalizedEnv;
export type Env = typeof env;

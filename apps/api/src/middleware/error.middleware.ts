import { Request, Response, NextFunction } from 'express';

const ERROR_MAP: Record<string, { status: number; message: string }> = {
  EMAIL_EXISTS: { status: 400, message: 'Email already registered' },
  PHONE_EXISTS: { status: 400, message: 'Phone number already registered' },
  USERNAME_EXISTS: { status: 400, message: 'Username already registered' },
  NATIONAL_ID_EXISTS: { status: 400, message: 'National ID already registered' },
  DUPLICATE_RESOURCE: { status: 400, message: 'A user with these details already exists' },
  INVALID_CREDENTIALS: { status: 401, message: 'Invalid username/phone number or password' },
  TERMS_NOT_ACCEPTED: { status: 403, message: 'You must accept the Terms and Conditions before continuing.' },
  TERMS_ACCEPTANCE_SESSION_INVALID: { status: 401, message: 'Your terms acceptance session is invalid or expired. Please sign up again.' },
  KYC_SESSION_INVALID: { status: 401, message: 'Your KYC session is invalid or expired. Please sign up again.' },
  OTP_EXPIRED: { status: 400, message: 'The verification code has expired. Please request a new one.' },
  OTP_INVALID: { status: 400, message: 'Invalid verification code' },
  SESSION_NOT_FOUND: { status: 401, message: 'Session not found. Please log in again.' },
  SESSION_EXPIRED: { status: 401, message: 'Your session has expired. Please log in again.' },
  USER_NOT_FOUND: { status: 404, message: 'User not found' },
  INSUFFICIENT_BALANCE: { status: 400, message: 'Insufficient balance for this transaction' },
  WALLET_NOT_FOUND: { status: 404, message: 'Wallet not found' },
  INVALID_AMOUNT: { status: 400, message: 'Invalid amount specified' },
  INVALID_NETWORK: { status: 400, message: 'Invalid network selected' },
  INVALID_PHONE_NUMBER: { status: 400, message: 'Invalid phone number' },
  UNSUPPORTED_PHONE_COUNTRY: { status: 400, message: 'Phone number country is not supported' },
  UNSUPPORTED_COUNTRY: { status: 400, message: 'This country is not supported for this operation' },
  UNSUPPORTED_CURRENCY: { status: 400, message: 'This currency is not supported for this operation' },
  COUNTRY_CURRENCY_MISMATCH: { status: 400, message: 'Country and currency do not match' },
  INVALID_PARAMETERS: { status: 400, message: 'Missing or invalid required fields' },
  IDEMPOTENCY_KEY_CONFLICT: { status: 409, message: 'This idempotency key is already in use by another user' },
  RATE_LIMIT: { status: 429, message: 'Too many requests. Please try again shortly.' },
  INVALID_ACCOUNT_NUMBER: { status: 400, message: 'Invalid account number' },
  ACCOUNT_NAME_MISMATCH: { status: 400, message: 'Account verification name does not match the supplied beneficiary name' },
  ACCOUNT_NOT_CREDITABLE: { status: 400, message: 'The selected account cannot receive funds for this corridor' },
  SAME_CURRENCY: { status: 400, message: 'Cannot swap between the same currency' },
  UNSUPPORTED_PAIR: { status: 400, message: 'This currency pair is not supported' },
  UNSUPPORTED_CORRIDOR: { status: 400, message: 'This payout corridor is not configured yet' },
  RATES_UNAVAILABLE: { status: 503, message: 'Live rates are currently unavailable. Please try again shortly.' },
  PAYMENT_INIT_FAILED: { status: 502, message: 'Payment initiation failed. Please try again.' },
  TRANSACTION_NOT_FOUND: { status: 404, message: 'Transaction not found' },
  CARD_NOT_TOKENIZED: { status: 400, message: 'A tokenized card is required. Make a successful card payment first.' },
  REFUND_WINDOW_EXPIRED: { status: 400, message: 'Refund window has expired. Refunds are only allowed within 24 hours.' },
  PIN_INVALID: { status: 400, message: 'Invalid transaction PIN' },
  PIN_NOT_SET: { status: 400, message: 'Transaction PIN is not set' },
  PIN_ALREADY_SET: { status: 400, message: 'Transaction PIN is already set' },
  PIN_TOKEN_REQUIRED: { status: 401, message: 'Transaction PIN verification is required' },
  PIN_TOKEN_EXPIRED: { status: 401, message: 'PIN verification expired. Please verify again.' },
  DAILY_LIMIT_EXCEEDED: { status: 400, message: 'Daily swap limit exceeded' },
  LIMIT_ABOVE_KYC_MAX: { status: 400, message: 'Requested limit exceeds your KYC maximum' },
  ACCOUNT_FROZEN: { status: 403, message: 'Your account is frozen' },
  TWO_FACTOR_INVALID: { status: 400, message: 'Invalid two-factor authentication code' },
  TWO_FACTOR_NOT_ENABLED: { status: 400, message: 'Two-factor authentication is not enabled' },
  TWO_FACTOR_SETUP_EXPIRED: { status: 400, message: '2FA setup expired. Please start again.' },
  TWO_FACTOR_TEMP_TOKEN_INVALID: { status: 401, message: 'Invalid or expired 2FA login session' },
  INVALID_NIN: { status: 422, message: 'NIN must be exactly 11 digits.' },
  INVALID_NATIONAL_ID: { status: 422, message: 'ID number format is invalid for your country.' },
  ID_ALREADY_VERIFIED: { status: 400, message: 'Your identity has already been verified.' },
  ID_VERIFICATION_ATTEMPTS_EXCEEDED: { status: 429, message: 'Too many verification attempts. Please try again tomorrow.' },
  VERIFICATION_SERVICE_UNAVAILABLE: { status: 503, message: 'Identity verification is temporarily unavailable. Please try again later.' },
  KYC_REQUIRED: { status: 403, message: 'Complete KYC to use this transfer feature.' },
  SELF_TRANSFER_NOT_ALLOWED: { status: 400, message: 'You cannot transfer to your own account.' },
  OTP_PROVIDER_AUTH_FAILED: { status: 502, message: 'OTP provider authentication failed. Please contact support.' },
  OTP_PROVIDER_UNAVAILABLE: { status: 503, message: 'OTP service is temporarily unavailable. Please try again.' },
};

export function errorMiddleware(
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const timestamp = new Date().toISOString();
  const mapped = ERROR_MAP[err.message];
  if (mapped) {
    console.error('[Global Error]', {
      url: req.url,
      method: req.method,
      status: mapped.status,
      message: err.message,
      timestamp,
    });

    res.status(mapped.status).json({
      success: false,
      error: err.message,
      message: mapped.message,
      timestamp,
    });
    return;
  }

  const runtimeError = err as Error & { statusCode?: number; status?: number; raw?: unknown };
  const statusCode = runtimeError.statusCode || runtimeError.status || 500;
  const errorCode = (runtimeError as { code?: string }).code || runtimeError.name || 'INTERNAL_ERROR';
  const message = runtimeError.message || 'Something went wrong. Please try again.';

  console.error('[Global Error]', {
    url: req.url,
    method: req.method,
    status: statusCode,
    message,
    stack: process.env.NODE_ENV !== 'production' ? runtimeError.stack : undefined,
    timestamp,
  });

  res.status(statusCode).json({
    success: false,
    error: errorCode,
    message,
    ...(process.env.NODE_ENV !== 'production' ? { debug: runtimeError.raw } : {}),
    timestamp,
  });
}

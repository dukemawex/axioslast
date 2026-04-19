import { apiClient, fundingClient } from '@/lib/api';

/**
 * Request OTP for payment verification via Interswitch
 */
export async function requestPaymentOTP(params: {
  customerPhone: string;
  transactionReference: string;
  amount: number;
}): Promise<{
  sessionToken: string;
  message: string;
  expiresInSeconds: number;
}> {
  const response = await apiClient.post('/otp/request', params);
  return response.data;
}

/**
 * Verify OTP code sent to user's phone
 */
export async function verifyPaymentOTP(params: {
  sessionToken: string;
  otp: string;
  transactionReference: string;
}): Promise<{
  verified: boolean;
  transferToken: string;
  message: string;
}> {
  const response = await apiClient.post('/otp/verify', params);
  return response.data;
}

/**
 * Resend OTP to user's phone
 */
export async function resendPaymentOTP(params: {
  sessionToken?: string;
  customerPhone: string;
  transactionReference: string;
  amount: number;
}): Promise<{
  sessionToken: string;
  message: string;
  expiresInSeconds: number;
}> {
  const response = await apiClient.post('/otp/resend', params);
  return response.data;
}

/**
 * Initiate payment after OTP verification
 */
export async function initiatePayment(params: {
  amount: number;
  currency?: 'NGN' | 'UGX' | 'KES' | 'GHS' | 'ZAR';
  transferToken: string;
  transactionReference: string;
}): Promise<{ paymentUrl: string; reference: string }> {
  const response = await apiClient.post('/wallets/deposit/initiate', params);
  return {
    paymentUrl: response.data.paymentUrl,
    reference: response.data.reference,
  };
}

/**
 * Verify payment status after processing
 */
export async function verifyPaymentStatus(reference: string): Promise<{ status: string }> {
  const response = await apiClient.get(`/wallets/deposit/verify/${reference}`);
  return {
    status: response.data.status,
  };
}

/**
 * Fund wallet via gateway (public endpoint, no auth required)
 */
export async function fundWalletViaGateway(params: {
  amount: number;
  email?: string;
  fullName?: string;
  name?: string;
}): Promise<{ transactionReference: string; amountMinor: number }> {
  const response = await fundingClient.post('/funding/initiate', params);
  return {
    transactionReference: response.data?.data?.txnRef,
    amountMinor: response.data?.data?.amountMinor,
  };
}

/**
 * Verify wallet funding status
 */
export async function getWalletBalance(reference: string): Promise<{ status: string }> {
  const response = await fundingClient.post('/funding/verify', {
    txnRef: reference,
  });
  return {
    status: response.data?.data?.status ?? 'pending',
  };
}

export async function fetchBanks(country: string): Promise<Array<{ id: string; code: string; name: string }>> {
  const response = await apiClient.get('/transfers/banks', { params: { country } });
  return response.data;
}

export async function initiateTransfer(payload: {
  amount: number;
  sourceCurrency: 'NGN' | 'UGX' | 'KES' | 'GHS' | 'ZAR';
  destinationCurrency: 'NGN' | 'UGX' | 'KES' | 'GHS' | 'ZAR';
  accountNumber: string;
  bankCode: string;
  country: string;
  narration?: string;
}): Promise<{
  previewId: string;
  recipientName: string;
  exchangeRate: string;
  youSend: string;
  theyReceive: string;
  fee: string;
  expiresIn: number;
}> {
  const response = await apiClient.post('/transfers/initiate', payload);
  return response.data;
}

export async function confirmTransfer(
  previewId: string,
  pin: string
): Promise<{ transferId: string; status: string; message: string }> {
  const response = await apiClient.post('/transfers/confirm', {
    previewId,
    transactionPin: pin,
  });
  return response.data;
}

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'https://web-production-8a774.up.railway.app';

function getAuthToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    const stored = localStorage.getItem('axiospay-auth');
    if (!stored) return '';
    const parsed = JSON.parse(stored);
    return parsed?.state?.accessToken || '';
  } catch {
    return '';
  }
}

export async function initiatePayment(data: {
  amount: number;
  email: string;
  customerId: string;
  description?: string;
}): Promise<{ success: boolean; data: { transactionRef: string; paymentUrl: string } }> {
  const response = await fetch(`${API_BASE}/api/v1/payments/initiate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getAuthToken()}`,
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.message || 'Payment initiation failed');
  }

  const result = await response.json();
  if (typeof window !== 'undefined' && result?.data?.data?.paymentUrl) {
    window.location.href = result.data.data.paymentUrl;
  }

  return result;
}

export async function verifyPayment(
  transactionRef: string
): Promise<{ success: boolean; message: string; data: unknown }> {
  const response = await fetch(`${API_BASE}/api/v1/payments/verify/${transactionRef}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getAuthToken()}`,
    },
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.message || 'Payment verification failed');
  }

  return response.json();
}

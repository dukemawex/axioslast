/**
 * Returns auth headers for Flutterwave v3 API calls.
 * Uses static Bearer key - no OAuth token fetch needed.
 */
export function getAuthHeaders(): Record<string, string> {
  const key = process.env.FLUTTERWAVE_SECRET_KEY;
  if (!key) {
    throw new Error('FLUTTERWAVE_SECRET_KEY is not set');
  }

  return {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
}

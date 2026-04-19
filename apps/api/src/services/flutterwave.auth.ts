import axios, { AxiosError } from 'axios';
import { redis } from '../config/redis';
import { env } from '../config/env';

const TOKEN_CACHE_KEY = 'flutterwave:access_token';
const TOKEN_ENDPOINT = 'https://auth.flutterwave.com/v1/token';

interface FlutterwaveTokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

function logFlutterwaveAuthError(context: string, error: unknown): void {
  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError;
    console.error(`[FlutterwaveAuth] ${context} failed`, {
      status: axiosError.response?.status,
      data: axiosError.response?.data,
      message: axiosError.message,
    });
    return;
  }

  console.error(`[FlutterwaveAuth] ${context} failed`, error);
}

export async function clearAccessToken(): Promise<void> {
  try {
    await redis.del(TOKEN_CACHE_KEY);
  } catch (error) {
    console.warn('[FlutterwaveAuth] Failed to clear token from Redis cache', error);
  }
}

export async function getAccessToken(): Promise<string> {
  try {
    const cached = await redis.get(TOKEN_CACHE_KEY);
    if (cached) {
      return cached;
    }
  } catch (error) {
    console.warn('[FlutterwaveAuth] Failed to read token from Redis cache', error);
  }

  try {
    const response = await axios.post<FlutterwaveTokenResponse>(
      TOKEN_ENDPOINT,
      {
        client_id: env.FLUTTERWAVE_CLIENT_ID,
        client_secret: env.FLUTTERWAVE_CLIENT_SECRET,
        grant_type: 'client_credentials',
      },
      {
        timeout: 20000,
        headers: {
          'Content-Type': 'application/json',
        },
      }
    );

    const token = response.data.access_token;
    const expiresIn = response.data.expires_in ?? 3600;
    const cacheTtl = Math.max(expiresIn - 60, 1);

    try {
      await redis.set(TOKEN_CACHE_KEY, token, 'EX', cacheTtl);
    } catch (error) {
      console.warn('[FlutterwaveAuth] Failed to cache token in Redis', error);
    }

    return token;
  } catch (error) {
    logFlutterwaveAuthError('OAuth token fetch', error);
    throw new Error('PAYMENT_INIT_FAILED');
  }
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

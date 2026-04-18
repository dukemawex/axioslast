import { interswitchPayoutProvider } from './interswitch.provider';
import type { PayoutProvider } from './types';

export function resolveZarProvider(): PayoutProvider | null {
  const provider = (process.env.PAYOUT_PROVIDER_ZAR || 'unsupported').trim().toLowerCase();
  return provider === 'interswitch' ? interswitchPayoutProvider : null;
}

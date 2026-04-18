import { interswitchPayoutProvider } from './interswitch.provider';
import type { PayoutProvider } from './types';

export function resolveKesProvider(): PayoutProvider | null {
  const provider = (process.env.PAYOUT_PROVIDER_KES || 'unsupported').trim().toLowerCase();
  return provider === 'interswitch' ? interswitchPayoutProvider : null;
}

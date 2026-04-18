import { interswitchPayoutProvider } from './interswitch.provider';
import type { PayoutProvider } from './types';

export function resolveGhsProvider(): PayoutProvider | null {
  const provider = (process.env.PAYOUT_PROVIDER_GHS || 'unsupported').trim().toLowerCase();
  return provider === 'interswitch' ? interswitchPayoutProvider : null;
}

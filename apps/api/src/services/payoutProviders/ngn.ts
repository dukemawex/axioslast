import { interswitchPayoutProvider } from './interswitch.provider';
import type { PayoutProvider } from './types';

export function resolveNgnProvider(): PayoutProvider | null {
  const provider = (process.env.PAYOUT_PROVIDER_NGN || 'interswitch').trim().toLowerCase();
  return provider === 'interswitch' ? interswitchPayoutProvider : null;
}
